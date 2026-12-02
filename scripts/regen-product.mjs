import { addIcons } from 'file:///D:/Code/dsh-svg-gen/src/library-ops.js'

const root = 'D:/Code/dsh-svg-gen'
const symbols = ['code', 'terminal', 'database', 'cloud', 'deploy', 'shield', 'user', 'settings']

for (const size of [24, 48]) {
  const result = await addIcons({
    root,
    library: 'product',
    icons: symbols.map((symbol) => ({ symbol })),
    styles: ['outline'],
    size,
  })
  if (size === 24) console.log('icons:', result.library.icons.length, 'dir:', result.directory)
}
console.log('rewritten')
