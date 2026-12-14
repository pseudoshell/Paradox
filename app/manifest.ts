import { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Wink',
    short_name: 'Wink',
    description: 'Beyond Answers',
    start_url: '/chat',
    display: 'standalone',
    background_color: '#f7f5ef',
    theme_color: '#22d3ee',
    icons: [
      {
        src: '/chaticons/paradox-192.png',
        sizes: '192x192',
        type: 'image/png',
      },
      {
        src: '/chaticons/paradox-512.png',
        sizes: '512x512',
        type: 'image/png',
      },
    ],
  };
}
