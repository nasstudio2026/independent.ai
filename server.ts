import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import { Modality, type LiveServerMessage } from '@google/genai';
import { NAS_STUDIO_SYSTEM_INSTRUCTION } from './server/config.js';
import { createGeminiClient } from './server/gemini.js';
import {
  handleApiRequest,
  parseCookieValue,
  SESSION_COOKIE_NAME,
} from './server/router.js';
import {
  checkAndIncrementUsage,
  getSiteSettings,
  getUserSessionState,
  verifySessionPayload,
} from './server/store.js';

async function startServer(): Promise<void> {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  // Delegate all /api/* HTTP routes to the shared serverless-compatible router
  app.all('/api/*', (req, res) => {
    void handleApiRequest(req, res);
  });

  // --- Vite / Static Frontend Serving ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  // --- HTTP + WebSocket Server for Real-Time Gemini Live Voice ---
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', 'http://localhost');
    if (reqUrl.pathname === '/api/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', async (clientWs, req) => {
    let liveSession: Awaited<ReturnType<ReturnType<typeof createGeminiClient>['live']['connect']>> | null = null;

    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const queryToken = reqUrl.searchParams.get('token') || '';
      const cookieToken = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
      const token = queryToken || cookieToken;
      const parsed = verifySessionPayload(token);

      if (!parsed) {
        clientWs.send(JSON.stringify({ error: 'Authentication required for Voice mode.' }));
        clientWs.close();
        return;
      }

      const sessionState = await getUserSessionState(parsed.userId);
      if (!sessionState.exists) {
        clientWs.send(JSON.stringify({ error: 'Session expired. Please sign in again.' }));
        clientWs.close();
        return;
      }
      if (sessionState.banned) {
        clientWs.send(JSON.stringify({ error: 'Your account has been banned by the owner.' }));
        clientWs.close();
        return;
      }
      if (sessionState.sessionVersion !== parsed.sessionVersion) {
        clientWs.send(JSON.stringify({ error: 'You were kicked by staff. Please sign in again.' }));
        clientWs.close();
        return;
      }
      const userId = parsed.userId;

      const siteSettings = await getSiteSettings();
      if (siteSettings.sitePaused) {
        clientWs.send(
          JSON.stringify({
            error: siteSettings.pauseMessage || 'Website is currently paused by the owner.',
          })
        );
        clientWs.close();
        return;
      }
      if (siteSettings.aiPaused) {
        clientWs.send(
          JSON.stringify({ error: 'All AIs are currently paused by the owner.' })
        );
        clientWs.close();
        return;
      }

      const updatedUser = await checkAndIncrementUsage(userId, { voiceCalls: 1 });
      const ai = createGeminiClient();

      liveSession = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Zephyr' },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: NAS_STUDIO_SYSTEM_INSTRUCTION,
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ ready: true, user: updatedUser }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
          },
          onerror: (err) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  error: err instanceof Error ? err.message : 'Voice session encountered an error.',
                })
              );
            }
          },
          onclose: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.close();
            }
          },
        },
      });

      clientWs.on('message', (rawData) => {
        if (!liveSession) return;
        try {
          const payload = JSON.parse(rawData.toString()) as { audio?: string; text?: string };
          if (payload.audio) {
            liveSession.sendRealtimeInput({
              audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          } else if (payload.text) {
            liveSession.sendRealtimeInput({ text: payload.text });
          }
        } catch {
          // Ignore malformed frame
        }
      });

      clientWs.on('close', () => {
        try {
          liveSession?.close();
        } catch {
          // Ignore close errors
        }
      });
    } catch (err) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            error: err instanceof Error ? err.message : 'Unable to start voice session.',
          })
        );
        clientWs.close();
      }
      try {
        liveSession?.close();
      } catch {
        // Ignore
      }
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Nas Studio AI (Independent.) listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
