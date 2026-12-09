// Названия 20 регионов (17 областей и 3 города республиканского значения)
// в том виде, в каком они хранятся в базе. Ключи совпадают с properties.name в /kz.json.
export const KZ_REGION_EN_TO_RU: Record<string, string> = {
  'Akmola':            'Акмолинская область',
  'Aktobe':            'Актюбинская область',
  'Almaty':            'Алматинская область',
  'Almaty (city)':     'город Алматы',
  'Atyrau':            'Атырауская область',
  'Abai':              'Область Абай',
  'Jambyl':            'Жамбылская область',
  'Ulytau':            'Область Ұлытау',
  'Kostanay':          'Костанайская область',
  'Kyzylorda':         'Кызылординская область',
  'Mangystau':         'Мангистауская область',
  'North Kazakhstan':  'Северо-Казахстанская область',
  'Astana':            'город Астана',
  'Pavlodar':          'Павлодарская область',
  'Shymkent (city)':   'город Шымкент',
  'Turkestan':         'Туркестанская область',
  'West Kazakhstan':   'Западно-Казахстанская область',
  'Karaganda':         'Карагандинская область',
  'Jetisu':            'Область Жетісу',
  'East Kazakhstan':   'Восточно-Казахстанская область',
};

export const KZ_REGIONS_RU: string[] = Object.values(KZ_REGION_EN_TO_RU).sort((a, b) => a.localeCompare(b, 'ru'));

/** Короткое имя для таблиц и графиков: «Акмолинская», «г. Алматы», «Абай». */
export function shortRegion(name: string): string {
  return name
    .replace(/^город /, 'г. ')
    .replace(/^Область /, '')
    .replace(/ область$/, '');
}
