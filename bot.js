import baileys, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const makeWASocket = baileys.default || baileys;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const FIREBASE_URL = process.env.FIREBASE_URL || 'https://dashbors-default-rtdb.firebaseio.com/dashboard';
const WHITELIST = (process.env.WHITELIST || '').split(',').filter(Boolean);
const AUTH_DIR = path.join(__dirname, 'auth');

fs.mkdirSync(AUTH_DIR, { recursive: true });

async function pushTaskToFirebase(task) {
  const url = `${FIREBASE_URL}/wa-tasks/${task.id}.json`;
  try {
    await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(task),
    });
    console.log('✅ משימה נשמרה בענן:', task.title);
  } catch (e) {
    console.error('❌ שגיאה בשמירה לFirebase:', e.message);
  }
}

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    browser: ['WA Tasks Bot', 'Chrome', '1.0'],
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('\n📱 סרקי את הקוד הזה עם וואטסאפ:\n');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') {
      console.log('✅ וואטסאפ מחובר!');
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) {
        console.log('🔄 מתחבר מחדש...');
        setTimeout(start, 5000);
      } else {
        console.log('❌ נותקת — מחק את תיקיית auth והפעל מחדש');
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      if (msg.key.fromMe) continue;
      const jid = msg.key.remoteJid;
      const sender = jid.split('@')[0].split(':')[0];
      if (WHITELIST.length && !WHITELIST.includes(sender)) continue;

      const text =
        msg.message?.conversation ||
        msg.message?.extendedTextMessage?.text ||
        '';

      const match = text.match(/^(משימה|task|טאסק)[:\s]+(.+)/i);
      if (!match) continue;

      const title = match[2].trim();
      const task = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 4),
        title,
        p: 'urgent',
        type: 'general',
        done: false,
        at: new Date().toISOString(),
        fromWA: true,
      };

      await pushTaskToFirebase(task);
      await sock.sendMessage(jid, { text: `✅ משימה נוספה לדשבורד: "${title}"` });
    }
  });
}

start();
