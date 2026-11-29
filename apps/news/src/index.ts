import process from 'node:process'

const newsUrl = 'https://raw.githubusercontent.com/ecmaos/ecmaos/main/NEWS.md'

const [count, url] = process.argv.slice(2)
const news = await fetch(url || newsUrl)
if (!news.ok) {
  process.stderr.write(`news: ${news.status} ${news.statusText}\n`)
  process.exit(1)
}

const entries = (await news.text()).split('---').slice(1).slice(0, parseInt(count || '5'))
for (const entry of entries) process.stdout.write(entry.trim() + '\n')
