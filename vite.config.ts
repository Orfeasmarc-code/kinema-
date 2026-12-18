import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: { target: 'safari16.4' },
  plugins: [
    react(),
    {
      name: 'kinema-offline',
      apply: 'build',
      writeBundle({ dir }) {
        if (!dir) throw new Error('Expected a build directory')
        // Include hashed Vite chunks and local public assets in the same revision.
        const files = readdirSync(dir, { recursive: true, withFileTypes: true })
          .filter(entry => entry.isFile() && entry.name !== 'sw.js')
          .map(entry => join(entry.parentPath, entry.name).slice(dir.length + 1).replaceAll('\\', '/'))
          .sort()
        const worker = readFileSync('sw.js', 'utf8')
        const hash = createHash('sha256').update(worker)
        for (const file of files) hash.update(file).update(readFileSync(join(dir, file)))
        writeFileSync(join(dir, 'sw.js'), worker
          .replace('__REVISION__', hash.digest('hex').slice(0, 16))
          .replace('__FILES__', JSON.stringify(files)))
      },
    },
  ],
})
