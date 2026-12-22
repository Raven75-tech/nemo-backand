import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { DashboardService } from '../dashboard/dashboard.service.js';
import type { PrismaService } from '../database/prisma.service.js';
import type {
  DashboardExpenseCategory,
  DashboardSummary,
} from '../dashboard/dashboard.types.js';
import { formatMinorAmount } from '../common/finance/money.js';
import { AiService } from './ai.service.js';
import type { OpenAiProvider } from './openai.provider.js';

const userId = 'c0a80101-0000-4000-8000-000000000001';
const conversationId = 'c0a80101-0000-4000-8000-000000000002';
const createdAt = new Date('2026-12-17T00:00:00.000Z');

const summary: DashboardSummary = {
  userName: 'Nemo User',
  currency: 'USD',
  period: {
    start: '2026-12-01T00:00:00.000Z',
    endExclusive: '2027-01-01T00:00:00.000Z',
  },
  dataBasis: 'RECORDED_TRANSACTIONS',
  incomeMinor: '50000',
  expensesMinor: '37500',
  balanceMinor: '12500',
  savingsAmountMinor: null,
  savingsSource: 'NOT_REPORTED',
  monthlyBudget: {
    limitMinor: '40000',
    spentMinor: '37500',
    budgets: [
      {
        id: 'budget-1',
        name: 'Subscriptions',
        category: 'Subscriptions',
        limitMinor: '5000',
        spentMinor: '1250',
        progressPercent: 25,
      },
    ],
  },
  savingsGoals: [],
};

const expenseBreakdown: DashboardExpenseCategory[] = [
  { category: 'Subscriptions', amountMinor: '1250', sharePercent: 33.33 },
];

function createService(
  reply = 'You have USD 125.00 remaining after recorded expenses.',
) {
  const transactionClient = {
    conversation: {
      create: vi.fn().mockResolvedValue({ id: conversationId }),
      update: vi.fn().mockResolvedValue({ id: conversationId }),
    },
    message: {
      create: vi.fn().mockImplementation(({ data }) =>
        Promise.resolve({
          id: `message-${data.role.toLowerCase()}`,
          ...data,
        }),
      ),
    },
  };
  const prisma = {
    conversation: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
    message: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    financialProfile: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    income: {
      findMany: vi.fn().mockResolvedValue([
        {
          source: 'Salary',
          amountMinor: 50000n,
          currency: 'USD',
          frequency: 'MONTHLY',
          receivedAt: createdAt,
          description: null,
        },
      ]),
    },
    transaction: {
      findMany: vi.fn().mockResolvedValue([
        {
          type: 'EXPENSE',
          amountMinor: 1250n,
          currency: 'USD',
          category: 'Subscriptions',
          merchant: 'Streaming service',
          description: null,
          occurredAt: createdAt,
        },
      ]),
    },
    $transaction: vi.fn((callback) => callback(transactionClient)),
  };
  const dashboardService = {
    getSummary: vi.fn().mockResolvedValue(summary),
    getExpenseBreakdown: vi.fn().mockResolvedValue(expenseBreakdown),
    getInsights: vi.fn().mockResolvedValue([
      {
        id: 'top-expense-category',
        title: 'Subscriptions are your top expense',
        description: 'They account for recorded spending this month.',
      },
    ]),
  };
  const openAiProvider = {
    complete: vi.fn().mockResolvedValue(reply),
  };
  const service = new AiService(
    prisma as unknown as PrismaService,
    dashboardService as unknown as DashboardService,
    openAiProvider as unknown as OpenAiProvider,
  );
  return {
    service,
    prisma,
    dashboardService,
    openAiProvider,
    transactionClient,
  };
}

describe('AiService', () => {
  it('scopes financial context to the JWT user and saves both chat messages', async () => {
    const {
      service,
      prisma,
      dashboardService,
      openAiProvider,
      transactionClient,
    } = createService();

    const response = await service.chat(userId, {
      message: '  How much remains this month?  ',
    });

    const asOfDate = dashboardService.getSummary.mock.calls[0]?.[1];
    expect(dashboardService.getSummary).toHaveBeenCalledWith(
      userId,
      expect.any(Date),
    );
    expect(dashboardService.getExpenseBreakdown).toHaveBeenCalledWith(
      userId,
      asOfDate,
    );
    expect(prisma.income.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId }),
      }),
    );
    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId }),
      }),
    );
    expect(openAiProvider.complete).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'system',
          content: expect.stringContaining(
            '"remainingAfterRecordedExpenses":"USD 125.00"',
          ),
        }),
        { role: 'user', content: 'How much remains this month?' },
      ]),
    );
    expect(transactionClient.message.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          conversationId,
          role: 'USER',
          content: 'How much remains this month?',
        }),
      }),
    );
    expect(transactionClient.message.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          conversationId,
          role: 'ASSISTANT',
          content: 'You have USD 125.00 remaining after recorded expenses.',
        }),
      }),
    );
    expect(response.conversationId).toBe(conversationId);
    expect(response.userMessage.role).toBe('USER');
    expect(response.assistantMessage.role).toBe('ASSISTANT');
  });

  it('rejects another user’s conversation before loading context or calling the model', async () => {
    const { service, prisma, openAiProvider } = createService();
    prisma.conversation.findFirst.mockResolvedValue(null);

    await expect(
      service.chat(userId, {
        message: 'What did I spend?',
        conversationId,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.conversation.findFirst).toHaveBeenCalledWith({
      where: { id: conversationId, userId },
      select: { id: true },
    });
    expect(openAiProvider.complete).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('uses the owner’s latest saved messages for follow-up context', async () => {
    const { service, prisma, openAiProvider, transactionClient } =
      createService();
    prisma.conversation.findFirst.mockResolvedValue({ id: conversationId });
    prisma.message.findMany.mockResolvedValue([
      {
        role: 'ASSISTANT',
        content: 'Your records show subscriptions.',
        createdAt,
      },
      { role: 'USER', content: 'Where did I spend?', createdAt },
    ]);

    await service.chat(userId, {
      message: 'And how much was that?',
      conversationId,
    });

    expect(prisma.conversation.findFirst).toHaveBeenCalledWith({
      where: { id: conversationId, userId },
      select: { id: true },
    });
    expect(openAiProvider.complete).toHaveBeenCalledWith(
      expect.arrayContaining([
        { role: 'user', content: 'Where did I spend?' },
        { role: 'assistant', content: 'Your records show subscriptions.' },
        { role: 'user', content: 'And how much was that?' },
      ]),
    );
    expect(transactionClient.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: conversationId, userId } }),
    );
  });

  it('does not save partial conversation messages when the model is unavailable', async () => {
    const { service, prisma, openAiProvider } = createService();
    openAiProvider.complete.mockRejectedValue(
      new ServiceUnavailableException('Provider unavailable.'),
    );

    await expect(
      service.chat(userId, { message: 'Help me understand my budget.' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns data-backed dashboard insights without asking the model to calculate them', async () => {
    const { service, dashboardService, openAiProvider } = createService();
    await expect(service.getInsights(userId)).resolves.toEqual({
      insights: [
        'Subscriptions are your top expense: They account for recorded spending this month.',
      ],
    });
    expect(dashboardService.getInsights).toHaveBeenCalledWith(userId);
    expect(openAiProvider.complete).not.toHaveBeenCalled();
    expect(formatMinorAmount('123456789012345', 'USD')).toBe(
      'USD 1234567890123.45',
    );
  });

  it('sets the conversation title from its first message when resuming an empty conversation', async () => {
    const { service, prisma, transactionClient } = createService();
    prisma.conversation.findFirst.mockResolvedValue({ id: conversationId });

    await service.chat(userId, {
      message: '  Help me plan this month  ',
      conversationId,
    });

    expect(transactionClient.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: conversationId, userId },
        data: expect.objectContaining({
          title: 'Help me plan this month',
        }),
      }),
    );
  });
});
