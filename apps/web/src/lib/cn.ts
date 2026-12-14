import { type ClassValue, clsx } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// Los tokens de `styles.css` que no son de Tailwind. Sin ellos, `text-caption` pasa por un color y
// `text-verified` lo borra, y un `p-0` no le gana a un `p-s6`. `cn.test.ts` los compara con el CSS.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: [
        'display',
        'h1',
        'h2',
        'stat',
        'body',
        'body-sm',
        'label',
        'caption',
        'mono-sm',
        'mono-body'
      ],
      spacing: ['s1', 's2', 's3', 's4', 's5', 's6', 's8', 's12'],
      shadow: ['e1', 'e2', 'modal']
    }
  }
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
