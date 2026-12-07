// Project NINE: executable experiment, not connected to the app.
import assert from 'node:assert/strict';
import test from 'node:test';

// In-memory stand-in for an atomic insert-if-absent. No real rooms or storage.
function fakeInbox() {
  const rooms = new Map();
  return {
    async insertIfAbsent(message) {
      const { roomId, messageId } = message;
      if (!rooms.has(roomId)) rooms.set(roomId, new Map());
      const room = rooms.get(roomId);
      if (room.has(messageId)) return false;
      room.set(messageId, Object.freeze({ ...message }));
      return true;
    },
    read(roomId, messageId) {
      return rooms.get(roomId)?.get(messageId);
    },
  };
}

async function publish(message, inbox, showPreview) {
  if (!(await inbox.insertIfAbsent(message))) return false;
  const { roomId, messageId, text } = message;
  const chars = Array.from(text);
  const preview = chars.length > 8 ? chars.slice(0, 8).join('') + '…' : text;
  await showPreview({ roomId, messageId, preview });
  return true;
}

const fixture = Object.freeze({
  roomId: 'room-a',
  messageId: 'message-1',
  text: 'A fictional full message, longer than its preview.',
});

test('save the full message before showing the preview; dismissal does not remove it', async () => {
  const inbox = fakeInbox();
  let banner;
  await publish(fixture, inbox, (value) => {
    banner = value;
    assert.equal(inbox.read(value.roomId, value.messageId)?.text, fixture.text);
  });
  assert.notEqual(banner.preview, fixture.text);
  const { roomId, messageId } = banner;
  banner = undefined;
  assert.deepEqual(inbox.read(roomId, messageId), fixture);
});

test('concurrent retries for the same room and message produce one preview', async () => {
  const inbox = fakeInbox();
  const shown = [];
  const outcomes = await Promise.all(
    [fixture, { ...fixture, text: 'A mismatched retry' }].map((message) =>
      publish(message, inbox, (value) => shown.push(value))
    )
  );
  assert.deepEqual(outcomes, [true, false]);
  assert.equal(shown.length, 1);
  assert.deepEqual(inbox.read(fixture.roomId, fixture.messageId), fixture);
});

test('reopening from a different room does not return the original message', async () => {
  const inbox = fakeInbox();
  await publish(fixture, inbox, () => {});
  assert.equal(inbox.read('room-b', fixture.messageId), undefined);
  const other = { ...fixture, roomId: 'room-b', text: 'Separate fixture' };
  await publish(other, inbox, () => {});
  assert.deepEqual(inbox.read('room-b', fixture.messageId), other);
  assert.deepEqual(inbox.read(fixture.roomId, fixture.messageId), fixture);
});

test('failed save cannot show a preview', async () => {
  const inbox = { async insertIfAbsent() { throw new Error('mock write failed'); } };
  await assert.rejects(
    publish(fixture, inbox, () => assert.fail('preview ran before a successful save')),
    /mock write failed/
  );
});
