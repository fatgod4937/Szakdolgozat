import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { ChatService } from './chat.service';
import { PushNotificationService } from './push-notification.service';

jest.mock('node:fs/promises', () => ({
  readFile: jest
    .fn()
    .mockResolvedValue(
      '### Known question?\n\n**English answer:** Known answer.\n\n**Magyar válasz:** Ismert válasz.\n\n### English only?\n\n**English answer:** Available in English.\n\n## Response Boundaries\n\n- Do not invent answers.',
    ),
}));

describe('support AI provider', () => {
  let fetchSpy: jest.SpiedFunction<typeof fetch>;

  async function createService(config: Record<string, string>) {
    const module = await Test.createTestingModule({
      providers: [
        ChatService,
        {
          provide: ConfigService,
          useValue: { get: (key: string) => config[key] },
        },
        { provide: PrismaService, useValue: {} },
        { provide: PushNotificationService, useValue: {} },
      ],
    }).compile();
    return module.get(ChatService);
  }

  function useControlledTimeout() {
    jest.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(
        () => controller.abort(new DOMException('Timed out', 'TimeoutError')),
        ms,
      );
      return controller.signal;
    });
  }

  beforeEach(() => {
    fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(
          JSON.stringify({ choices: [{ message: { content: '  Answer  ' } }] }),
          { status: 200 },
        ),
      );
  });

  afterEach(() => jest.restoreAllMocks());

  it('requests the ordered free OpenRouter models and key even when legacy settings exist', async () => {
    const service = await createService({
      OPENROUTER_API_KEY: 'test-openrouter-key',
      AI_API_KEY: 'test-legacy-key',
      AI_API_URL: 'https://legacy.example.test/chat',
      AI_MODEL: 'legacy-model',
    });

    await expect(
      service.answerSupportQuestion('Another question?', 'en'),
    ).resolves.toEqual({
      answer: 'Answer',
    });
    const [url, options] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(options?.headers).toEqual({
      Authorization: 'Bearer test-openrouter-key',
      'Content-Type': 'application/json',
    });
    const body = JSON.parse(String(options?.body));
    expect(body).not.toHaveProperty('model');
    expect(body).toEqual(
      expect.objectContaining({
        models: [
          'google/gemma-4-31b-it:free',
          'nvidia/nemotron-3.5-lightning:free',
        ],
        reasoning: { enabled: false },
        messages: expect.arrayContaining([
          { role: 'user', content: 'Another question?' },
        ]),
      }),
    );
  });

  it('keeps documented answers local even when OpenRouter is configured', async () => {
    const service = await createService({ OPENROUTER_API_KEY: 'test-key' });
    await expect(
      service.answerSupportQuestion('Known question?', 'en'),
    ).resolves.toEqual({
      answer: 'Known answer.',
    });
    await expect(
      service.answerSupportQuestion('Known question?', 'hu'),
    ).resolves.toEqual({
      answer: 'Ismert válasz.',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    ['hu-HU', 'How do I edit my profile?', 'Hungarian'],
    ['en', 'Hogyan szerkeszthetem a profilomat?', 'English'],
    ['de', 'Wie bearbeite ich mein Profil?', 'English'],
  ])(
    'instructs the model to answer in the app language for %s',
    async (language, question, answerLanguage) => {
      const service = await createService({ OPENROUTER_API_KEY: 'test-key' });
      await service.answerSupportQuestion(question, language);

      const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      expect(body.messages[0].content).toContain(
        `Reply in ${answerLanguage}, regardless of the language of the user's question.`,
      );
      expect(body.messages[1]).toEqual({ role: 'user', content: question });
    },
  );

  it.each([
    ['hu', 'Ismert válasz.', 'Known answer.'],
    ['en', 'Known answer.', 'Ismert válasz.'],
    ['de', 'Known answer.', 'Ismert válasz.'],
  ])(
    'sends one FAQ translation for %s while retaining other guidance',
    async (language, included, excluded) => {
      const service = await createService({ OPENROUTER_API_KEY: 'test-key' });
      await service.answerSupportQuestion('Another question?', language);

      const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as {
        messages: Array<{ role: string; content: string }>;
      };
      const prompt = body.messages[0].content;
      expect(prompt).toContain(included);
      expect(prompt).not.toContain(excluded);
      expect(prompt).toContain('Available in English.');
      expect(prompt).toContain('Do not invent answers.');
    },
  );

  it('does not send a legacy key when OpenRouter is not configured', async () => {
    const service = await createService({
      AI_API_KEY: 'test-legacy-key',
      AI_API_URL: 'https://legacy.example.test/chat',
      AI_MODEL: 'legacy-model',
    });
    await expect(
      service.answerSupportQuestion('Another question?', 'en'),
    ).resolves.toEqual({
      answer:
        'I cannot answer this question. Please contact Floofs support by email.',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reports OpenRouter rate limits without retrying', async () => {
    fetchSpy.mockResolvedValue(new Response('', { status: 429 }));
    const service = await createService({ OPENROUTER_API_KEY: 'test-key' });
    await expect(
      service.answerSupportQuestion('Another question?', 'en'),
    ).rejects.toMatchObject({
      status: 429,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('allows a response to arrive after the previous 20-second timeout', async () => {
    const service = await createService({ OPENROUTER_API_KEY: 'test-key' });
    jest.useFakeTimers();
    try {
      useControlledTimeout();
      fetchSpy.mockImplementation(
        (_url, options) =>
          new Promise((resolve, reject) => {
            options?.signal?.addEventListener('abort', () =>
              reject(options.signal?.reason),
            );
            setTimeout(
              () =>
                resolve(
                  new Response(
                    JSON.stringify({
                      choices: [{ message: { content: 'Slow answer' } }],
                    }),
                  ),
                ),
              21_000,
            );
          }),
      );

      const result = service.answerSupportQuestion('Another question?', 'en');
      await jest.advanceTimersByTimeAsync(21_000);
      await expect(result).resolves.toEqual({ answer: 'Slow answer' });
    } finally {
      jest.useRealTimers();
    }
  });

  it('reports a timeout so the client can retry the question', async () => {
    const service = await createService({ OPENROUTER_API_KEY: 'test-key' });
    jest.useFakeTimers();
    try {
      useControlledTimeout();
      fetchSpy.mockImplementation(
        (_url, options) =>
          new Promise((_resolve, reject) => {
            options?.signal?.addEventListener('abort', () =>
              reject(options.signal?.reason),
            );
          }),
      );

      let settled = false;
      const result = service.answerSupportQuestion('Another question?', 'en');
      const rejected = expect(result).rejects.toMatchObject({ status: 504 });
      void result.then(
        () => {
          settled = true;
        },
        () => {
          settled = true;
        },
      );
      await jest.advanceTimersByTimeAsync(44_999);
      expect(settled).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      await rejected;
    } finally {
      jest.useRealTimers();
    }
  });

  it('returns the existing support fallback for other provider failures', async () => {
    fetchSpy.mockResolvedValue(new Response('', { status: 503 }));
    const service = await createService({ OPENROUTER_API_KEY: 'test-key' });
    await expect(
      service.answerSupportQuestion('Another question?', 'en'),
    ).resolves.toEqual({
      answer:
        'I cannot answer this question. Please contact Floofs support by email.',
    });
  });
});
