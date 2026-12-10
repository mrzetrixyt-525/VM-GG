import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import AdmZip from 'adm-zip';
import express from 'express';
import multer from 'multer';
import { VPS_ROOT_DIR } from './paths.ts';
import { detectArchiveType, resolveConfinedPath } from '../src/utils/vpsLogic.ts';

const execFileAsync = promisify(execFile);

export function createFilesRouter() {
  const router = express.Router();

  const storage = multer.diskStorage({
    destination: (req, _file, cb) => {
      try {
        const reqPath = typeof req.query.path === 'string' ? req.query.path : '';
        const targetDir = resolveConfinedPath(VPS_ROOT_DIR, reqPath);
        fs.mkdirSync(targetDir, { recursive: true });
        cb(null, targetDir);
      } catch (err) {
        cb(err as Error, VPS_ROOT_DIR);
      }
    },
    filename: (_req, file, cb) => {
      const safeName = path.basename(file.originalname).replace(/[\r\n]/g, '_');
      cb(null, safeName || `upload-${Date.now()}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: 100 * 1024 * 1024, files: 20 },
  });

  router.get('/list', async (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      const dirPath = resolveConfinedPath(VPS_ROOT_DIR, relPath);
      const entries = await fs.promises.readdir(dirPath, { withFileTypes: true });

      const items = await Promise.all(
        entries.map(async (entry) => {
          const full = path.join(dirPath, entry.name);
          try {
            const st = await fs.promises.lstat(full);
            const isDir = entry.isDirectory();
            return {
              name: entry.name,
              path: path.relative(VPS_ROOT_DIR, full).replace(/\\/g, '/'),
              isDirectory: isDir,
              size: isDir ? 0 : st.size,
              modifiedAt: st.mtime.toISOString(),
              mode: `0${(st.mode & 0o777).toString(8)}`,
              archiveType: isDir ? null : detectArchiveType(entry.name),
            };
          } catch {
            return null;
          }
        }),
      );

      const valid = items
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort((a, b) => {
          if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
          return a.name.localeCompare(b.name);
        });

      res.json({
        rootDir: VPS_ROOT_DIR,
        currentPath: path.relative(VPS_ROOT_DIR, dirPath).replace(/\\/g, '/'),
        items: valid,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to list directory' });
    }
  });

  router.get('/read', async (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      const filePath = resolveConfinedPath(VPS_ROOT_DIR, relPath);
      const st = await fs.promises.stat(filePath);
      if (st.isDirectory()) {
        res.status(400).json({ error: 'Cannot read directory as file' });
        return;
      }
      if (st.size > 1024 * 1024) {
        res.status(400).json({ error: 'File exceeds 1 MB inline editor limit' });
        return;
      }
      const content = await fs.promises.readFile(filePath, 'utf8');
      res.json({ path: relPath, content, size: st.size });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to read file' });
    }
  });

  router.post('/write', async (req, res) => {
    try {
      const { path: relPath, content } = req.body as { path?: string; content?: string };
      if (!relPath || typeof relPath !== 'string') {
        res.status(400).json({ error: 'File path is required' });
        return;
      }
      const filePath = resolveConfinedPath(VPS_ROOT_DIR, relPath);
      await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      await fs.promises.writeFile(filePath, typeof content === 'string' ? content : '', 'utf8');
      res.json({ ok: true, path: path.relative(VPS_ROOT_DIR, filePath).replace(/\\/g, '/') });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to write file' });
    }
  });

  router.post('/mkdir', async (req, res) => {
    try {
      const { path: relPath } = req.body as { path?: string };
      if (!relPath || typeof relPath !== 'string') {
        res.status(400).json({ error: 'Folder path is required' });
        return;
      }
      const dirPath = resolveConfinedPath(VPS_ROOT_DIR, relPath);
      await fs.promises.mkdir(dirPath, { recursive: true });
      res.json({ ok: true, path: path.relative(VPS_ROOT_DIR, dirPath).replace(/\\/g, '/') });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create folder' });
    }
  });

  router.post('/upload', upload.array('files', 20), (req, res) => {
    const uploaded = (req.files as Express.Multer.File[] | undefined) || [];
    res.json({
      ok: true,
      count: uploaded.length,
      files: uploaded.map((f) => ({
        name: f.filename,
        size: f.size,
      })),
    });
  });

  router.post('/extract', async (req, res) => {
    try {
      const { path: relPath, destination } = req.body as { path?: string; destination?: string };
      if (!relPath || typeof relPath !== 'string') {
        res.status(400).json({ error: 'Archive path is required' });
        return;
      }
      const archivePath = resolveConfinedPath(VPS_ROOT_DIR, relPath);
      const archiveType = detectArchiveType(archivePath);
      if (!archiveType) {
        res.status(400).json({ error: 'Unsupported archive format. Supported: .zip, .tar.gz, .tgz, .tar' });
        return;
      }

      const defaultDest = path.dirname(relPath);
      const destDir = resolveConfinedPath(VPS_ROOT_DIR, destination ?? defaultDest);
      await fs.promises.mkdir(destDir, { recursive: true });

      if (archiveType === 'zip') {
        const zip = new AdmZip(archivePath);
        const entries = zip.getEntries();
        for (const entry of entries) {
          const entryTarget = resolveConfinedPath(destDir, entry.entryName);
          if (entry.isDirectory) {
            await fs.promises.mkdir(entryTarget, { recursive: true });
          } else {
            await fs.promises.mkdir(path.dirname(entryTarget), { recursive: true });
            await fs.promises.writeFile(entryTarget, entry.getData());
          }
        }
        res.json({ ok: true, extractedCount: entries.length, destination: path.relative(VPS_ROOT_DIR, destDir) });
        return;
      }

      if (archiveType === 'tar.gz') {
        await execFileAsync('tar', ['--no-same-owner', '-xzf', archivePath, '-C', destDir]);
      } else {
        await execFileAsync('tar', ['--no-same-owner', '-xf', archivePath, '-C', destDir]);
      }

      res.json({ ok: true, destination: path.relative(VPS_ROOT_DIR, destDir) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Extraction failed' });
    }
  });

  router.post('/compress', async (req, res) => {
    try {
      const { path: relPath } = req.body as { path?: string };
      if (!relPath || typeof relPath !== 'string') {
        res.status(400).json({ error: 'Target path is required' });
        return;
      }
      const targetPath = resolveConfinedPath(VPS_ROOT_DIR, relPath);
      if (targetPath === path.resolve(VPS_ROOT_DIR)) {
        res.status(400).json({ error: 'Cannot compress entire root workspace at once' });
        return;
      }
      const st = await fs.promises.stat(targetPath);
      const zip = new AdmZip();
      const baseName = path.basename(targetPath);
      if (st.isDirectory()) {
        zip.addLocalFolder(targetPath, baseName);
      } else {
        zip.addLocalFile(targetPath);
      }
      const outPath = `${targetPath}.zip`;
      resolveConfinedPath(VPS_ROOT_DIR, path.relative(VPS_ROOT_DIR, outPath));
      zip.writeZip(outPath);
      res.json({ ok: true, archivePath: path.relative(VPS_ROOT_DIR, outPath).replace(/\\/g, '/') });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Compression failed' });
    }
  });

  router.post('/chmod', async (req, res) => {
    try {
      const { path: relPath, mode } = req.body as { path?: string; mode?: string };
      if (!relPath || !mode || !/^[0-7]{3,4}$/.test(mode.trim())) {
        res.status(400).json({ error: 'Valid path and octal mode (e.g. 0755) are required' });
        return;
      }
      const targetPath = resolveConfinedPath(VPS_ROOT_DIR, relPath);
      await fs.promises.chmod(targetPath, Number.parseInt(mode.trim(), 8));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'chmod failed' });
    }
  });

  router.post('/rename', async (req, res) => {
    try {
      const { from, to } = req.body as { from?: string; to?: string };
      if (!from || !to) {
        res.status(400).json({ error: 'Source and target paths are required' });
        return;
      }
      const src = resolveConfinedPath(VPS_ROOT_DIR, from);
      const dst = resolveConfinedPath(VPS_ROOT_DIR, to);
      await fs.promises.mkdir(path.dirname(dst), { recursive: true });
      await fs.promises.rename(src, dst);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rename failed' });
    }
  });

  router.delete('/delete', async (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      if (!relPath) {
        res.status(400).json({ error: 'Cannot delete root workspace' });
        return;
      }
      const targetPath = resolveConfinedPath(VPS_ROOT_DIR, relPath);
      if (targetPath === path.resolve(VPS_ROOT_DIR)) {
        res.status(400).json({ error: 'Cannot delete root workspace' });
        return;
      }
      await fs.promises.rm(targetPath, { recursive: true, force: true });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Delete failed' });
    }
  });

  router.get('/download', (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      const targetPath = resolveConfinedPath(VPS_ROOT_DIR, relPath);
      if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      res.download(targetPath);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Download failed' });
    }
  });

  return router;
}
