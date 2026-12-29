import { appendFileSync } from 'node:fs'

const markerPath = process.argv[2]
if (!markerPath) {
  process.exit(1)
}

appendFileSync(markerPath, `${process.pid}\n`, 'utf8')

const timer = setInterval(() => {}, 1000)

const shutdown = () => {
  clearInterval(timer)
  process.exit(0)
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
