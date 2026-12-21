import { AccessoryStyle, AvatarConfig, HatStyle, OutfitStyle } from './types.js';

export const SKIN_PALETTE = [
  '#F7D7C4',
  '#EBC1A6',
  '#D69F7E',
  '#B87A56',
  '#8D5538',
  '#F2DFD3',
  '#E0B18F',
  '#C98E6B',
];

export const HAIR_PALETTE = [
  '#231E26',
  '#4A2E1B',
  '#8B4513',
  '#D4A24C',
  '#B8432E',
  '#E8E6E1',
  '#3A4D6B',
  '#5D3B6E',
];

export const OUTFIT_PRIMARY_PALETTE = [
  '#C84B31', // Ember Red
  '#2D6A4F', // Pine Green
  '#2B59C3', // Cobalt Blue
  '#D49B35', // Ochre Gold
  '#7B3F8C', // Cozy Plum
  '#1F7A8C', // Deep Teal
  '#B56576', // Dusty Rose
  '#5C4742', // Bark Brown
  '#E07A5F', // Terracotta
  '#4F772D', // Moss Olive
  '#3D405B', // Twilight Slate
  '#E9C46A', // Warm Straw
];

export const OUTFIT_SECONDARY_PALETTE = [
  '#F4ECE1', // Cream
  '#2B2832', // Ink Charcoal
  '#D9B88F', // Tan Leather
  '#8C5E3C', // Saddle Brown
  '#E76F51', // Coral Accent
  '#457B9D', // Steel Blue
  '#A7C957', // Sage
  '#F2CC8F', // Honey
];

export const HAT_OPTIONS: { id: HatStyle; label: string }[] = [
  { id: 'none', label: 'Đầu Trần' },
  { id: 'beanie', label: 'Mũ Len' },
  { id: 'witch', label: 'Mũ Phù Thủy' },
  { id: 'hunter', label: 'Mũ Thợ Săn' },
  { id: 'hood', label: 'Mũ Trùm' },
  { id: 'straw', label: 'Nón Rơm' },
  { id: 'helm', label: 'Mũ Hiệp Sĩ' },
  { id: 'crown', label: 'Vương Miện' },
  { id: 'wolf_ears', label: 'Tai Sói' },
];

export const OUTFIT_OPTIONS: { id: OutfitStyle; label: string }[] = [
  { id: 'tunic', label: 'Áo Làng Cổ' },
  { id: 'sweater', label: 'Áo Len Ấm' },
  { id: 'cloak', label: 'Áo Choàng' },
  { id: 'vest', label: 'Áo Gi-lê Da' },
  { id: 'tabard', label: 'Giáp Hộ Vệ' },
  { id: 'robe', label: 'Trường Bào' },
  { id: 'flannel', label: 'Áo Tiều Phu' },
  { id: 'noble', label: 'Áo Quý Tộc' },
];

export const ACCESSORY_OPTIONS: { id: AccessoryStyle; label: string }[] = [
  { id: 'none', label: 'Không Có' },
  { id: 'scarf', label: 'Khăn Choàng' },
  { id: 'glasses', label: 'Kính Tròn' },
  { id: 'beard', label: 'Râu Quai Nón' },
  { id: 'eyepatch', label: 'Bịt Mắt' },
  { id: 'backpack', label: 'Ba Lô Da' },
  { id: 'lantern_belt', label: 'Đèn Thắt Lưng' },
];

export const EYE_OPTIONS: { id: AvatarConfig['eyeStyle']; label: string }[] = [
  { id: 'cozy', label: 'Thân Thiện' },
  { id: 'round', label: 'To Tròn' },
  { id: 'sharp', label: 'Sắc Bén' },
  { id: 'wide', label: 'Ngơ Ngác' },
];

export const DEFAULT_AVATAR: AvatarConfig = {
  skinColor: '#EBC1A6',
  hairColor: '#231E26',
  primaryColor: '#C84B31',
  secondaryColor: '#F4ECE1',
  hat: 'beanie',
  outfit: 'cloak',
  accessory: 'scarf',
  eyeStyle: 'cozy',
};

export const BOT_PROFILES: { name: string; avatar: AvatarConfig; personality: 'logical' | 'chaotic' | 'cautious' | 'bold' }[] = [
  {
    name: 'Minh Khôi',
    personality: 'logical',
    avatar: { skinColor: '#F7D7C4', hairColor: '#231E26', primaryColor: '#2B59C3', secondaryColor: '#F4ECE1', hat: 'hunter', outfit: 'cloak', accessory: 'glasses', eyeStyle: 'sharp' },
  },
  {
    name: 'Linh Chi',
    personality: 'cautious',
    avatar: { skinColor: '#F2DFD3', hairColor: '#4A2E1B', primaryColor: '#2D6A4F', secondaryColor: '#F2CC8F', hat: 'witch', outfit: 'robe', accessory: 'scarf', eyeStyle: 'round' },
  },
  {
    name: 'Tuấn Kiệt',
    personality: 'bold',
    avatar: { skinColor: '#D69F7E', hairColor: '#8B4513', primaryColor: '#D49B35', secondaryColor: '#2B2832', hat: 'helm', outfit: 'tabard', accessory: 'beard', eyeStyle: 'sharp' },
  },
  {
    name: 'Thảo Vy',
    personality: 'chaotic',
    avatar: { skinColor: '#EBC1A6', hairColor: '#B8432E', primaryColor: '#B56576', secondaryColor: '#F4ECE1', hat: 'beanie', outfit: 'sweater', accessory: 'backpack', eyeStyle: 'wide' },
  },
  {
    name: 'Hoàng Nam',
    personality: 'logical',
    avatar: { skinColor: '#E0B18F', hairColor: '#231E26', primaryColor: '#1F7A8C', secondaryColor: '#D9B88F', hat: 'hood', outfit: 'vest', accessory: 'lantern_belt', eyeStyle: 'cozy' },
  },
  {
    name: 'Ngọc Hân',
    personality: 'cautious',
    avatar: { skinColor: '#F7D7C4', hairColor: '#D4A24C', primaryColor: '#7B3F8C', secondaryColor: '#F4ECE1', hat: 'crown', outfit: 'noble', accessory: 'none', eyeStyle: 'round' },
  },
  {
    name: 'Đức Anh',
    personality: 'bold',
    avatar: { skinColor: '#C98E6B', hairColor: '#4A2E1B', primaryColor: '#E07A5F', secondaryColor: '#2B2832', hat: 'straw', outfit: 'flannel', accessory: 'eyepatch', eyeStyle: 'sharp' },
  },
  {
    name: 'Khánh Linh',
    personality: 'chaotic',
    avatar: { skinColor: '#EBC1A6', hairColor: '#5D3B6E', primaryColor: '#4F772D', secondaryColor: '#F2CC8F', hat: 'wolf_ears', outfit: 'tunic', accessory: 'scarf', eyeStyle: 'wide' },
  },
  {
    name: 'Quốc Bảo',
    personality: 'logical',
    avatar: { skinColor: '#B87A56', hairColor: '#E8E6E1', primaryColor: '#5C4742', secondaryColor: '#D9B88F', hat: 'none', outfit: 'vest', accessory: 'beard', eyeStyle: 'cozy' },
  },
  {
    name: 'Phương Anh',
    personality: 'cautious',
    avatar: { skinColor: '#F2DFD3', hairColor: '#3A4D6B', primaryColor: '#3D405B', secondaryColor: '#E76F51', hat: 'beanie', outfit: 'cloak', accessory: 'glasses', eyeStyle: 'round' },
  },
  {
    name: 'Gia Huy',
    personality: 'bold',
    avatar: { skinColor: '#D69F7E', hairColor: '#231E26', primaryColor: '#E9C46A', secondaryColor: '#8C5E3C', hat: 'hunter', outfit: 'flannel', accessory: 'backpack', eyeStyle: 'cozy' },
  },
];

export function randomAvatar(seedIndex?: number): AvatarConfig {
  if (seedIndex !== undefined) {
    return { ...BOT_PROFILES[seedIndex % BOT_PROFILES.length].avatar };
  }
  const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
  return {
    skinColor: pick(SKIN_PALETTE),
    hairColor: pick(HAIR_PALETTE),
    primaryColor: pick(OUTFIT_PRIMARY_PALETTE),
    secondaryColor: pick(OUTFIT_SECONDARY_PALETTE),
    hat: pick(HAT_OPTIONS).id,
    outfit: pick(OUTFIT_OPTIONS).id,
    accessory: pick(ACCESSORY_OPTIONS).id,
    eyeStyle: pick(EYE_OPTIONS).id,
  };
}
