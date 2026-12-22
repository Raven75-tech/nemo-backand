import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { CreateConversationDto } from './dto/create-conversation.dto.js';

const VISIBLE_MESSAGE_ROLES = ['USER', 'ASSISTANT'] as const;
const PREVIEW_LENGTH = 240;

@Injectable()
export class ConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(userId: string, dto: CreateConversationDto) {
    const title = dto.title?.trim() || null;
    const conversation = await this.prisma.conversation.create({
      data: { userId, title },
      select: { id: true, title: true, createdAt: true, updatedAt: true },
    });
    return {
      ...conversation,
      createdAt: conversation.createdAt.toISOString(),
      updatedAt: conversation.updatedAt.toISOString(),
      messageCount: 0,
      lastMessage: null,
    };
  }

  async list(userId: string) {
    const conversations = await this.prisma.conversation.findMany({
      where: { userId },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        title: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
        messages: {
          where: { role: { in: [...VISIBLE_MESSAGE_ROLES] } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: { role: true, content: true, createdAt: true },
        },
      },
    });

    return conversations.map((conversation) => {
      const lastMessage = conversation.messages[0];
      return {
        id: conversation.id,
        title: conversation.title,
        createdAt: conversation.createdAt.toISOString(),
        updatedAt: conversation.updatedAt.toISOString(),
        messageCount: conversation._count.messages,
        lastMessage: lastMessage
          ? {
              role: lastMessage.role,
              content: lastMessage.content.slice(0, PREVIEW_LENGTH),
              createdAt: lastMessage.createdAt.toISOString(),
            }
          : null,
      };
    });
  }

  async getConversation(userId: string, id: string) {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id, userId },
      select: {
        id: true,
        title: true,
        createdAt: true,
        updatedAt: true,
        _count: { select: { messages: true } },
      },
    });
    if (!conversation) {
      throw new NotFoundException('Conversation not found.');
    }

    return {
      id: conversation.id,
      title: conversation.title,
      createdAt: conversation.createdAt.toISOString(),
      updatedAt: conversation.updatedAt.toISOString(),
      messageCount: conversation._count.messages,
    };
  }

  async getMessages(userId: string, id: string) {
    await this.requireOwnedConversation(userId, id);
    const messages = await this.prisma.message.findMany({
      where: {
        conversationId: id,
        role: { in: [...VISIBLE_MESSAGE_ROLES] },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, role: true, content: true, createdAt: true },
    });
    return messages.map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      createdAt: message.createdAt.toISOString(),
    }));
  }

  async delete(userId: string, id: string): Promise<{ deleted: true }> {
    await this.requireOwnedConversation(userId, id);
    await this.prisma.conversation.delete({ where: { id, userId } });
    return { deleted: true };
  }

  private async requireOwnedConversation(userId: string, id: string) {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!conversation) {
      throw new NotFoundException('Conversation not found.');
    }
    return conversation;
  }
}
