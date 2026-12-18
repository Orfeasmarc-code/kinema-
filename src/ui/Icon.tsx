const paths = {
  video: 'M4 4h16v16H4zM10 9l5 3-5 3z',
  ruler: 'm3 15 12-12 6 6L9 21zM7 11l3 3m1-7 3 3m1-7 3 3',
  track: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6m12-3a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  chart: 'M3 3v18h18M7 15l4-5 4 2 6-7',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9.1 9a3 3 0 1 1 4.7 2.45c-1.3.8-1.8 1.15-1.8 2.55M12 17h.01',
  plus: 'M5 12h14M12 5v14',
  close: 'M6 6l12 12M6 18 18 6',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  shield: 'M12 2c3.4 2.1 6 2.9 8 3.2v6.2c0 5.3-3.7 8.5-8 10.6-4.3-2.1-8-5.3-8-10.6V5.2C6 4.9 8.6 4.1 12 2Zm-3.5 9.8 2.45 2.45L16 9.2',
  play: 'M6 4.8a1 1 0 0 1 1.5-.86l12 7.2a1 1 0 0 1 0 1.72l-12 7.2a1 1 0 0 1-1.5-.86Z',
  wave: 'M1 12h3l2-6 3 13 4-17 3 14 2-7 2 3h3',
}

export function Icon({ name, size = 20 }: { name: keyof typeof paths, size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={name === 'play' ? 'currentColor' : 'none'}
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]} />
  </svg>
}
