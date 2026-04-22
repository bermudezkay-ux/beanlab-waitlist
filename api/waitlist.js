import { google } from 'googleapis';

const SPREADSHEET_ID = process.env.GOOGLE_SPREADSHEET_ID;
const CLIENT_EMAIL = process.env.GOOGLE_CLIENT_EMAIL;

function normalizePrivateKey(raw) {
  if (!raw) return '';
  let key = raw.trim();
  // Strip surrounding quotes if Vercel added them
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1);
  }
  // Convert escaped \n to real newlines
  key = key.replace(/\\n/g, '\n');
  return key;
}

async function getSheets() {
  const privateKey = normalizePrivateKey(process.env.GOOGLE_PRIVATE_KEY);
  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: CLIENT_EMAIL,
      private_key: privateKey,
    },
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const authClient = await auth.getClient();
  return google.sheets({ version: 'v4', auth: authClient });
}

async function getExistingEmails(sheets) {
  try {
    const res = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: 'Sheet1!A:A',
    });
    return (res.data.values || []).flat().map((e) => e.toLowerCase());
  } catch {
    return [];
  }
}

export default async function handler(req, res) {
  // GET — view signups count
  if (req.method === 'GET') {
    const key = req.headers['x-admin-key'] || req.query.key;
    const adminKey = process.env.ADMIN_KEY || 'beanlab2026';
    if (key !== adminKey) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const sheets = await getSheets();
      const result = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: 'Sheet1!A:C',
      });
      const rows = result.data.values || [];
      // Skip header row
      const entries = rows.slice(1).map(([email, methods, joinedAt]) => ({
        email,
        methods,
        joinedAt,
      }));
      return res.status(200).json({ total: entries.length, entries });
    } catch (err) {
      return res.status(500).json({ error: 'Failed to read sheet', detail: err.message });
    }
  }

  // POST — new signup
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { email, methods } = req.body || {};

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Valid email required' });
  }

  try {
    const sheets = await getSheets();

    // Check for duplicate
    const existing = await getExistingEmails(sheets);
    if (existing.includes(email.toLowerCase())) {
      return res.status(200).json({ message: 'Already on the list!' });
    }

    // Append new row
    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: 'Sheet1!A:C',
      valueInputOption: 'USER_ENTERED',
      requestBody: {
        values: [[email, (methods || []).join(', '), new Date().toISOString()]],
      },
    });

    return res.status(200).json({ message: 'Welcome to the waitlist!' });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to save', detail: err.message });
  }
}
