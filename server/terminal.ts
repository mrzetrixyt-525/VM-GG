import { spawn, type ChildProcess } from 'node:child_process';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { verifySessionToken } from './auth.ts';
import { getInteractiveShellSpawnSpec } from './proot.ts';

const PYTHON_PTY_BRIDGE = `
import fcntl, os, pty, select, signal, struct, sys, termios

cols = int(sys.argv[1]) if len(sys.argv) > 1 else 100
rows = int(sys.argv[2]) if len(sys.argv) > 2 else 30
cmd_argv = sys.argv[3:] if len(sys.argv) > 3 else ['/bin/bash', '-i']

pid, master_fd = pty.fork()
if pid == 0:
    os.execvp(cmd_argv[0], cmd_argv)

def set_winsize(fd, r, c):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', r, c, 0, 0))

set_winsize(master_fd, rows, cols)

def on_winch(signum, frame):
    pass

signal.signal(signal.SIGWINCH, on_winch)

stdin_fd = sys.stdin.fileno()
stdout_fd = sys.stdout.fileno()

try:
    while True:
        rlist, _, _ = select.select([master_fd, stdin_fd], [], [])
        if master_fd in rlist:
            try:
                data = os.read(master_fd, 4096)
            except OSError:
                break
            if not data:
                break
            os.write(stdout_fd, data)
        if stdin_fd in rlist:
            data = os.read(stdin_fd, 4096)
            if not data:
                break
            # Check for inline resize escape prefix: \\x1b]999;COLS;ROWS\\x07
            if b'\\x1b]999;' in data:
                parts = data.split(b'\\x1b]999;')
                if parts[0]:
                    os.write(master_fd, parts[0])
                for seg in parts[1:]:
                    if b'\\x07' in seg:
                        meta, rest = seg.split(b'\\x07', 1)
                        try:
                            c_s, r_s = meta.decode().split(';')
                            set_winsize(master_fd, int(r_s), int(c_s))
                        except Exception:
                            pass
                        if rest:
                            os.write(master_fd, rest)
            else:
                os.write(master_fd, data)
finally:
    try:
        os.close(master_fd)
    except OSError:
        pass
`;

export function setupTerminalWebSocket(server: import('node:http').Server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    try {
      const reqUrl = new URL(request.url || '/', 'http://localhost');
      if (reqUrl.pathname !== '/ws/terminal') {
        return;
      }

      const token = reqUrl.searchParams.get('token');
      const session = verifySessionToken(token);
      if (!session) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const cols = Math.max(20, Math.min(300, Number.parseInt(reqUrl.searchParams.get('cols') || '100', 10) || 100));
    const rows = Math.max(10, Math.min(120, Number.parseInt(reqUrl.searchParams.get('rows') || '28', 10) || 28));

    const spec = getInteractiveShellSpawnSpec();

    const ptyProc: ChildProcess = spawn(
      'python3',
      ['-u', '-c', PYTHON_PTY_BRIDGE, String(cols), String(rows), ...spec.argv],
      {
        cwd: spec.cwd,
        env: {
          ...process.env,
          ...spec.env,
        },
      },
    );

    ptyProc.stdout?.on('data', (chunk: Buffer) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'output', data: chunk.toString('utf8') }));
      }
    });

    ptyProc.stderr?.on('data', (chunk: Buffer) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'output', data: chunk.toString('utf8') }));
      }
    });

    ptyProc.on('exit', (code) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'exit', code: code ?? 0 }));
        ws.close();
      }
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as { type: string; data?: string; cols?: number; rows?: number };
        if (msg.type === 'input' && typeof msg.data === 'string') {
          ptyProc.stdin?.write(msg.data);
        } else if (msg.type === 'resize' && msg.cols && msg.rows) {
          const c = Math.max(20, Math.min(300, Math.floor(msg.cols)));
          const r = Math.max(10, Math.min(120, Math.floor(msg.rows)));
          ptyProc.stdin?.write(`\x1b]999;${c};${r}\x07`);
        }
      } catch {
        // ignore malformed frame
      }
    });

    ws.on('close', () => {
      if (!ptyProc.killed) {
        ptyProc.kill('SIGTERM');
      }
    });
  });
}
