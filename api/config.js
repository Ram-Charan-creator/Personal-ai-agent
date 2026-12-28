export default function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  return res.status(200).json({
    googleClientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
  });
}
