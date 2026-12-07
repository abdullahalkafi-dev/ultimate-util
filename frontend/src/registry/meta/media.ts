import type { ToolMeta } from '../types';

export const mediaTools: ToolMeta[] = [
  {
    id: 'F-006', slug: 'image-compressor', name: 'Image Compressor', category: 'media', tier: 'client',
    icon: 'shrink', status: 'live', keywords: ['image', 'compress', 'png', 'jpg', 'webp', 'avif', 'tinypng', 'optimize'],
    description: 'Cut PNG, JPG and WebP size by up to 80%.',
  },
  {
    id: 'F-007', slug: 'bulk-resizer-converter', name: 'Bulk Resizer & Converter', category: 'media', tier: 'client',
    icon: 'resize', status: 'live', keywords: ['image', 'resize', 'convert', 'batch', 'webp', 'avif', 'heic', 'svg'],
    description: 'Batch resize and convert AVIF, WebP, PNG, JPG, SVG.',
  },
  {
    id: 'F-008', slug: 'image-editor', name: 'Image Editor', category: 'media', tier: 'client',
    icon: 'edit', status: 'live', keywords: ['image', 'edit', 'crop', 'rotate', 'filter', 'layers', 'annotate', 'blur', 'meme', 'gif', 'caption'],
    description: 'Crop, meme captions, color themes, layers, annotate and photo GIFs.',
  },
  {
    id: 'F-009', slug: 'background-remover', name: 'Background Remover', category: 'media', tier: 'client',
    icon: 'wand', status: 'live', keywords: ['background', 'remove', 'cutout', 'transparent', 'ai', 'portrait'],
    description: 'Cut out subjects with an on-device AI model.',
  },
  {
    id: 'F-010', slug: 'exif-tool', name: 'EXIF Viewer & Stripper', category: 'media', tier: 'client',
    icon: 'tag', status: 'live', keywords: ['exif', 'metadata', 'gps', 'privacy', 'photo', 'strip'],
    description: 'See camera and GPS data, wipe it before sharing.',
    optInNetwork: ['Map tiles (Show on map)'],
  },
  {
    id: 'F-011', slug: 'video-gif-maker', name: 'Video Editor, Trimmer & GIF Maker', category: 'media', tier: 'client',
    icon: 'video', status: 'live', keywords: ['video', 'editor', 'gif', 'trim', 'cut', 'crop', 'color', 'gpu', 'audio', 'mp4', 'ffmpeg', 'convert', 'meme'],
    description: 'Cut clips, crop, color themes, GPU/CPU export and GIFs.',
  },
];
