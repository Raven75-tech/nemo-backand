import { NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../database/prisma.service.js';
import { ConversationsService } from './conversations.service.js';

const userId = 'c0a80101-0000-4000-8000-000000000001';
const conversationId = 'c0a80101-0000-4000-8000-000000000002';
const createdAt = new Date('2026-12-17T00:00:00.000Z');

function createService() {
  const prisma = {
    conversation: {
      create: vi.fn().mockResolvedValue({
        id: conversationId,
        title: 'Help me plan',
        createdAt,
        updatedAt: createdAt,
      }),
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue({
        id: conversationId,
        title: 'Help me plan',
        createdAt,
        updatedAt: createdAt,
        _count: { messages: 2 },
      }),
      delete: vi.fn().mockResolvedValue({ id: conversationId }),
    },
    message: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'message-1',
          role: 'USER',
          content: 'How much remains?',
          createdAt,
        },
        {
          id: 'message-2',
          role: 'ASSISTANT',
          content: 'Your records show...',
          createdAt: new Date(createdAt.getTime() + 1),
        },
      ]),
    },
  };
  return {
    prisma,
    service: new ConversationsService(prisma as unknown as PrismaService),
  };
}

describe('ConversationsService', () => {
  it('creates a conversation for the authenticated user and normalizes a blank title', async () => {
    const { prisma, service } = createService();
    prisma.conversation.create.mockResolvedValue({
      id: conversationId,
      title: null,
      createdAt,
      updatedAt: createdAt,
    });

    await expect(service.create(userId, { title: '   ' })).resolves.toMatchObject(
      { id: conversationId, title: null, messageCount: 0 },
    );
    expect(prisma.conversation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { userId, title: null },
      }),
    );
  });

  it('lists only the authenticated user’s conversations with a latest-message preview', async () => {
    const { prisma, service } = createService();
    prisma.conversation.findMany.mockResolvedValue([
      {
        id: conversationId,
        title: 'Help me plan',
        createdAt,
        updatedAt: createdAt,
        _count: { messages: 2 },
        messages: [
          {
            role: 'ASSISTANT',
            content: 'Your records show...',
            createdAt,
          },
        ],
      },
    ]);

    await expect(service.list(userId)).resolves.toMatchObject([
      {
        id: conversationId,
        messageCount: 2,
        lastMessage: { role: 'ASSISTANT', content: 'Your records show...' },
      },
    ]);
    expect(prisma.conversation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId } }),
    );
  });

  it('returns messages in chronological order only after confirming ownership', async () => {
    const { prisma, service } = createService();

    const messages = await service.getMessages(userId, conversationId);

    expect(prisma.conversation.findFirst).toHaveBeenCalledWith({
      where: { id: conversationId, userId },
      select: { id: true },
    });
    expect(prisma.message.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          conversationId,
          role: { in: ['USER', 'ASSISTANT'] },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    );
    expect(messages.map((message) => message.role)).toEqual([
      'USER',
      'ASSISTANT',
    ]);
  });

  it('does not expose or delete a conversation owned by another user', async () => {
    const { prisma, service } = createService();
    prisma.conversation.findFirst.mockResolvedValue(null);

    await expect(
      service.getConversation(userId, conversationId),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.delete(userId, conversationId),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prisma.conversation.delete).not.toHaveBeenCalled();
    expect(prisma.message.findMany).not.toHaveBeenCalled();
  });
});
