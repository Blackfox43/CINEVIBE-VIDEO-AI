import Stripe from 'stripe';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';

let stripeClient: Stripe | null = null;
function getStripe(): Stripe {
  if (!stripeClient) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error('STRIPE_SECRET_KEY environment variable is required');
    stripeClient = new Stripe(key);
  }
  return stripeClient;
}

if (!getApps().length) {
  initializeApp();
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use('/api/webhook', express.raw({ type: 'application/json' }));
  app.use(express.json());

  app.post('/api/create-checkout-session', async (req, res) => {
    try {
      const { userId } = req.body;
      if (!userId) return res.status(400).json({ error: 'Missing userId' });
      
      const stripe = getStripe();
      const session = await stripe.checkout.sessions.create({
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'usd',
            product_data: { name: 'CineVibe Pro (Monthly)', description: '500 Credits, 4K Export' },
            unit_amount: 2900,
            recurring: { interval: 'month' }
          },
          quantity: 1,
        }],
        mode: 'subscription',
        success_url: `${req.headers.origin}?success=true`,
        cancel_url: `${req.headers.origin}?canceled=true`,
        client_reference_id: userId,
      });

      res.json({ url: session.url });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: (e as Error).message });
    }
  });

  app.post('/api/webhook', async (req, res) => {
    const sig = req.headers['stripe-signature'];
    const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;
    
    let event;
    try {
      if (endpointSecret && sig) {
        event = getStripe().webhooks.constructEvent(req.body, sig, endpointSecret);
      } else {
        event = JSON.parse(req.body.toString());
      }
    } catch (err) {
      return res.status(400).send(`Webhook Error: ${(err as Error).message}`);
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = session.client_reference_id;
      if (userId) {
        try {
          const db = getFirestore();
          await db.collection('users').doc(userId).update({
            tier: 'Pro',
            credits: FieldValue.increment(500),
            updatedAt: FieldValue.serverTimestamp()
          });
        } catch (e) {
          console.error("Failed to update user in DB:", e);
          return res.status(500).send('Retry needed');
        }
      }
    }
    res.status(200).send();
  });

  // API Route: Cloud-side Proxy to handle video chunking/streaming
  // Takes a URL and proxies the video, supporting Range requests
  app.get('/api/proxy-video', async (req, res) => {
    try {
      const videoUrl = req.query.url as string;
      const apiKey = req.headers['x-goog-api-key'] as string;
      if (!videoUrl) {
        return res.status(400).send('Missing video URL');
      }

      // Fetch headers to support Range requests
      let fetchOptions: any = {
        method: 'GET',
        headers: {}
      };
      
      if (apiKey) {
        fetchOptions.headers['x-goog-api-key'] = apiKey;
      }
      
      if (req.headers.range) {
        fetchOptions.headers['Range'] = req.headers.range;
      }

      let response;
      let retries = 2; // Retry mechanism for fluctuating data
      while (retries > 0) {
        try {
          response = await fetch(videoUrl, fetchOptions);
          break; // success
        } catch (error) {
          retries--;
          console.log(`Fetch failed, retrying... (${retries} left)`);
          if (retries === 0) throw error;
          await new Promise(r => setTimeout(r, 1000));
        }
      }

      if (!response) {
        return res.status(500).send('Failed to fetch upstream video');
      }

      // Explicitly set necessary proxy headers for Adaptive Bitrate / Chunking
      const headersToPass = ['content-length', 'content-type', 'content-range', 'accept-ranges', 'content-disposition', 'cache-control'];
      headersToPass.forEach(h => {
        if (response!.headers.has(h)) res.setHeader(h, response!.headers.get(h)!);
      });
      res.status(response.status);

      if (!response.body) {
        return res.end();
      }

      // Stream the body efficiently
      const reader = response.body.getReader();
      const push = async () => {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              res.end();
              break;
            }
            res.write(Buffer.from(value));
          }
        } catch (err) {
          console.error("Proxy streaming error", err);
          res.end();
        }
      };
      push();

    } catch (err) {
      console.error(err);
      res.status(500).send('Proxy error');
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
