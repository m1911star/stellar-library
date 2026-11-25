import type { ReadingDocument } from './reader';
import type { LibraryBook } from './library-contract';

// Shared world coordinates keep exhibit decks, navigation and character support in agreement.
export const OBSERVATION_RING = { floor: 6.8 * 3 + 0.57, inner: 11.8, outer: 20.2 };
export const SECTORS = [
  { id: 'NAV-A', label: '航路博物', title: '星图航路与异星博物', english: 'ASTROGATION / XENO-BIOTA', color: '#8be9df', location: '地面 · 中庭内环', angle: 2.56, radius: 17.2, floor: 0.13, span: 1.4 },
  { id: 'HUM-B', label: '人类文明', title: '人类记忆与文明考古', english: 'EARTH HERITAGE / CIVILIZATIONS', color: '#e8be7d', location: '地面 · 中庭外环', angle: -2.56, radius: 22, floor: 0.13, span: 1.4 },
  { id: 'VOY-C', label: '时空诗篇', title: '时空哲学与深空诗篇', english: 'CHRONO-FOLD / DEEP EXPANSE', color: '#b4a0e6', location: '四层 · 空中观景环', angle: Math.PI, radius: 17.4, floor: OBSERVATION_RING.floor, span: 1.4 },
] as const;
export type SectorId = typeof SECTORS[number]['id'];

export type ExhibitRecord = {
  id: string; sector: SectorId; title: string; english: string; category: string; year: string; color: string; description: string;
  document?: ReadingDocument;
};
export type SceneDisplaySlot = ExhibitRecord & {
  source: 'curated' | 'library';
  libraryBookId?: string;
  format?: 'pdf' | 'epub';
  coverUrl?: string;
  pageCount?: number;
};

export function libraryBookToSlot(book: LibraryBook, fallback: ExhibitRecord): SceneDisplaySlot {
  const year = book.addedAt ? new Date(book.addedAt).getFullYear() : NaN;
  const unit = book.format === 'epub' ? '章' : '页';
  return {
    id: fallback.id,
    sector: fallback.sector,
    color: fallback.color,
    source: 'library',
    libraryBookId: book.id,
    format: book.format,
    coverUrl: book.coverUrl,
    pageCount: book.pageCount,
    title: book.title,
    english: (book.author || book.collection || 'PERSONAL ARCHIVE').toUpperCase(),
    category: [book.collection, book.category].filter(Boolean).join(' · ') || `个人藏书 · ${book.format.toUpperCase()}`,
    year: Number.isFinite(year) ? `${year} 入库 · ${book.pageCount} ${unit}` : `${book.pageCount} ${unit}`,
    description: book.description || `来自本机个人书库的真实藏书《${book.title}》，可直接在此翻阅。`,
    document: {
      bookId: book.id,
      title: book.title,
      author: book.author,
      file: book.fileUrl,
      sourceUrl: book.sourceUrl,
      license: book.license,
      licenseEvidence: book.rightsUrl,
      attribution: [book.author || '作者未填写', book.license || '个人使用 · 未审核分发许可', `文档版本 ${book.versionId.slice(0, 8)}`].join(' · '),
    },
  };
}

export function buildDisplaySlots(libraryBooks: LibraryBook[]): SceneDisplaySlot[] {
  return EXHIBITS.map((record, index) => {
    const book = libraryBooks[index];
    return book ? libraryBookToSlot(book, record) : { ...record, source: 'curated' };
  });
}
export const EXHIBITS: ExhibitRecord[] = [
  { id: 'A-001', sector: 'NAV-A', title: '群星航路图谱', english: 'ATLAS OF LOST STARS', category: '星图学 · 探索档案', year: '星历 2186', color: '#8be9df', description: '第一代远航者将陌生的星空逐一命名。那些早已熄灭的星辰，仍在这本图谱中保留着抵达它们的航线。翻开它，就像重新踏上一次没有归期的旅程。' },
  { id: 'A-002', sector: 'HUM-B', title: '来自地球的信', english: 'LETTERS FROM EARTH', category: '人类记忆 · 文学典藏', year: '星历 2209', color: '#e8be7d', description: '雨落在屋檐上的声音，厨房里尚未冷却的茶，和一句来不及说完的再见。这些平凡的片段，被离开故乡的人们封存在同一册书里。',
    document: {
      title: '我喜欢看书', author: 'Letta Machoga', file: 'books/zh-0087_read.pdf',
      sourceUrl: 'https://www.storybookscanada.ca/stories/zh/0087/',
      license: 'CC BY 3.0', licenseEvidence: 'books/zh-0087_read.rights.md',
      attribution: 'Letta Machoga 著 · Wiehan de Jager 绘 · dohliam 中文翻译；Storybooks Canada / African Storybook；CC BY 3.0；原样再分发，未修改。',
    },
  },
  { id: 'A-003', sector: 'VOY-C', title: '时间折叠手稿', english: 'THE CHRONOFOLD MANUSCRIPT', category: '想象科学 · 禁书珍本', year: '星历 2371', color: '#b4a0e6', description: '一位虚构的时间旅行者，在不同年代写下同一段话。手稿的页码并不连续，却总能在最后一页，遇见尚未发生的开头。' },
  { id: 'A-004', sector: 'NAV-A', title: '异星植物索引', english: 'BOTANICA OF OTHER WORLDS', category: '异星博物 · 自然志', year: '星历 2418', color: '#8cceac', description: '在没有太阳的海底开花的森林，依靠极光授粉的藤蔓，以及用一千年展开一片叶子的树。这里收藏着想象中的生命，以及人类对它们的好奇。' },
  { id: 'A-005', sector: 'HUM-B', title: '零号文明日志', english: 'CIVILIZATION ZERO', category: '文明考古 · 遗迹档案', year: '纪年未知', color: '#e49d7c', description: '考古队从一颗无人星球的地下，找到了这份日志。它没有记录王朝或战争，只记下了一个文明每天仰望星空时，提出的最后一个问题。' },
  { id: 'A-006', sector: 'VOY-C', title: '深空的回声', english: 'ECHOES OF THE SILENT SEA', category: '星际诗篇 · 声音记忆', year: '星历 2492', color: '#8bbcdf', description: '宇宙没有为我们保存声音，但有人把思念写成了诗。这册深空诗集，收录了航行者在漫长静默中，为遥远世界创作的六百种问候。' },
];

export function exhibitPosition(record: ExhibitRecord) {
  const sector = SECTORS.find(item => item.id === record.sector)!;
  const members = EXHIBITS.filter(item => item.sector === record.sector);
  // ponytail: a small curated arc, not unlimited shelf capacity; add a sector/deck when an arc fills up.
  const angle = sector.angle + Math.sign(sector.angle) * (0.5 - (members.indexOf(record) + 1) / (members.length + 1)) * sector.span;
  return { x: Math.sin(angle) * sector.radius, y: sector.floor, z: -Math.cos(angle) * sector.radius, angle };
}

export function sectorAt(x: number, y: number, z: number): SectorId | null {
  const radius = Math.hypot(x, z), angle = Math.atan2(x, -z);
  let nearest: SectorId | null = null, distance = Infinity;
  for (const sector of SECTORS) {
    const delta = Math.atan2(Math.sin(angle - sector.angle), Math.cos(angle - sector.angle));
    const radial = Math.abs(radius - sector.radius);
    if (Math.abs(y - sector.floor) < 0.5 && Math.abs(delta) <= sector.span / 2 && radial < 4 && radial < distance) {
      nearest = sector.id; distance = radial;
    }
  }
  return nearest;
}
