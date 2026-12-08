import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ChatRepository } from '../../src/modules/communication/chat/repository/chat.repository.js';
import { PresenceRepository } from '../../src/modules/communication/chat/repository/presence.repository.js';
import {
  newId,
  repositoryHarness,
  type RepositoryHarness,
} from '../support/repositories.js';

describe('Chat repositories on MongoDB', () => {
  let h: RepositoryHarness;
  let chat: ChatRepository;
  let presence: PresenceRepository;
  const companyA = newId();
  const companyB = newId();
  const [ann, bob, cat] = [newId(), newId(), newId()];

  beforeAll(async () => {
    h = await repositoryHarness([ChatRepository, PresenceRepository]);
    chat = h.get(ChatRepository);
    presence = h.get(PresenceRepository);
  });
  afterAll(() => h.close());

  it('numbers concurrent messages without gaps or duplicates, for members only', async () => {
    const conversation = await chat.create(ann, bob, companyA);
    const id = String(conversation?._id);
    const sent = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        chat.addMessage(id, i % 2 ? ann : bob, `m${i}`, companyA),
      ),
    );
    expect(
      sent
        .map((message) => message?.sequenceNumber)
        .sort((a, b) => (a ?? 0) - (b ?? 0)),
    ).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(await chat.addMessage(id, cat, 'intruder', companyA)).toBeNull();
    expect(
      await chat.addMessage(id, ann, 'wrong company', companyB),
    ).toBeNull();
    expect(await chat.listMessages(id, companyB)).toEqual([]);
    expect(await chat.membership(id, cat, companyA)).toEqual({
      kind: 'stranger',
    });
    expect(await chat.membership(id, ann, companyB)).toEqual({
      kind: 'missing',
    });
  });

  it('marks seen only within the conversation, ignoring a message id from another one', async () => {
    const one = String((await chat.create(ann, cat, companyA))?._id);
    const two = String((await chat.create(bob, cat, companyA))?._id);
    const first = await chat.addMessage(one, ann, 'a1', companyA);
    await chat.addMessage(one, ann, 'a2', companyA);
    const elsewhere = await chat.addMessage(two, bob, 'b1', companyA);

    expect(await chat.markSeen(one, cat, companyA, String(first?._id))).toBe(1);
    // An id from conversation two does not limit (or reach) conversation one.
    expect(
      await chat.markSeen(one, cat, companyA, String(elsewhere?._id)),
    ).toBe(1);
    expect((await chat.listMessages(two, companyA)).map((m) => m.seen)).toEqual(
      [false],
    );
    expect(await chat.markSeen(one, ann, companyA)).toBe(0);
    expect(await chat.partnersOf(cat, companyA)).toEqual(
      expect.arrayContaining([ann, bob]),
    );
    expect(await chat.partnersOf(cat, companyB)).toEqual([]);
  });

  it('stores presence with the company and reads it within the company only', async () => {
    await presence.setOnline(ann, companyA);
    const at = new Date('2026-12-08T10:00:00Z');
    await presence.setOffline(bob, companyA, at);
    const seen = await presence.of([ann, bob], companyA);
    expect(seen.get(ann)).toEqual({ online: true, lastSeen: null });
    expect(seen.get(bob)).toEqual({ online: false, lastSeen: at });
    expect((await presence.of([ann, bob], companyB)).size).toBe(0);
  });
});
