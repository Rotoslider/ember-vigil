/** What the window of the desktop app may load, open and use. */
import { describe, expect, it } from 'vitest';
import { isOutsideLink, isOwn, mayAsk, mayHave } from './rules';

const ORIGIN = 'http://127.0.0.1:49152';

describe('the window of the desktop app', () => {
  it('loads the game\'s own address and nothing else', () => {
    for (const own of [`${ORIGIN}/`, `${ORIGIN}/assets/index.js`, `${ORIGIN}/api/status?refresh=1`, `blob:${ORIGIN}/0b0f9f8e-1111-4222-8333-444455556666`, 'data:image/png;base64,AAAA']) expect(isOwn(own, ORIGIN), own).toBe(true);
    for (const foreign of [
      'https://example.com/', 'http://127.0.0.1:49153/', 'http://localhost:49152/', 'https://127.0.0.1:49152/', 'http://127.0.0.1.example.com:49152/',
      'http://example.com@127.0.0.2:49152/', 'file:///etc/passwd', 'blob:https://example.com/0b0f9f8e', 'ws://example.com/', 'not an address', '',
    ]) expect(isOwn(foreign, ORIGIN), foreign).toBe(false);
  });

  it('hands web links to the system\'s browser, and nothing that is not a web link', () => {
    for (const link of ['https://example.com/keys', 'http://example.com/']) expect(isOutsideLink(link, ORIGIN), link).toBe(true);
    for (const other of [`${ORIGIN}/dev/zoo.html`, 'file:///home/anna/.ssh/id_ed25519', 'mailto:someone@example.com', 'javascript:alert(1)', 'ms-settings:privacy', 'https://user:secret@example.com/', 'smb://server/share', '']) {
      expect(isOutsideLink(other, ORIGIN), other).toBe(false);
    }
  });

  it('gives the game\'s own page the microphone, and nobody the camera', () => {
    expect(mayAsk('media', `${ORIGIN}/`, ORIGIN, ['audio'])).toBe(true);
    expect(mayAsk('media', `${ORIGIN}/`, ORIGIN, ['video'])).toBe(false);
    expect(mayAsk('media', `${ORIGIN}/`, ORIGIN, ['audio', 'video'])).toBe(false);
    expect(mayAsk('media', `${ORIGIN}/`, ORIGIN, [])).toBe(false);
    expect(mayAsk('media', `${ORIGIN}/`, ORIGIN)).toBe(false);
    expect(mayAsk('media', 'https://example.com/', ORIGIN, ['audio'])).toBe(false);
    expect(mayAsk('media', 'http://127.0.0.1:49153/', ORIGIN, ['audio'])).toBe(false);
    expect(mayHave('media', ORIGIN, ORIGIN, 'audio')).toBe(true);
    expect(mayHave('media', ORIGIN, ORIGIN, 'video')).toBe(false);
    expect(mayHave('media', ORIGIN, ORIGIN, 'unknown')).toBe(false);
    expect(mayHave('media', ORIGIN, ORIGIN)).toBe(false);
    expect(mayHave('media', 'https://example.com', ORIGIN, 'audio')).toBe(false);
  });

  it('lets the Copy buttons of the game write text, and gives no other permission', () => {
    expect(mayAsk('clipboard-sanitized-write', `${ORIGIN}/`, ORIGIN)).toBe(true);
    expect(mayAsk('clipboard-sanitized-write', 'https://example.com/', ORIGIN)).toBe(false);
    for (const permission of ['clipboard-read', 'geolocation', 'notifications', 'display-capture', 'mediaKeySystem', 'midi', 'midiSysex', 'pointerLock', 'fullscreen', 'openExternal', 'window-management', 'fileSystem', 'hid', 'serial', 'usb', 'speaker-selection', 'storage-access', 'top-level-storage-access', 'idle-detection', 'keyboardLock', 'unknown']) {
      expect(mayAsk(permission, `${ORIGIN}/`, ORIGIN, ['audio']), permission).toBe(false);
      expect(mayHave(permission, ORIGIN, ORIGIN, 'audio'), permission).toBe(false);
    }
  });
});
