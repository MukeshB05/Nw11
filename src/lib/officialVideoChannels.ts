export type OfficialVideoLanguage = 'tamil' | 'malayalam' | 'hindi';

export interface OfficialVideoChannel {
  handle: string;
  channelId: string;
  name: string;
  languages: OfficialVideoLanguage[];
  aliases?: string[];
}

/**
 * Verified official YouTube Music Video channels with real YouTube Channel IDs (UC...).
 * Deduplicated across languages (shared channels carry multiple entries in `languages`).
 * Corrections applied:
 *  - @MalayalamCassette -> @MalayalamCassettes (UCAD8x8K7FPX0MSgGU0JRUuA)
 *  - @CinemaPaattu resolved via channel ID (UC3hq-Y2L8_bBfc_MbJDr3Rg)
 */
export const OFFICIAL_MUSIC_VIDEO_CHANNELS: OfficialVideoChannel[] = [
  // Shared multi-language labels
  {
    handle: '@divomusicofficial',
    channelId: 'UC5rGGthSt-CQue8V0bj1bWg',
    name: 'Divo Music',
    languages: ['tamil', 'malayalam'],
  },
  {
    handle: '@UniversalMusicIndiaOfficial',
    channelId: 'UCye6Oz0mg46S362LwARGVcA',
    name: 'Universal Music India',
    languages: ['tamil', 'hindi'],
  },

  // Tamil Official Music Video Channels
  {
    handle: '@SonyMusicSouthOfficial',
    channelId: 'UCn4rEMqKtwBQ6-oEwbd4PcA',
    name: 'Sony Music South',
    languages: ['tamil'],
  },
  {
    handle: '@SonyMusicSouthVEVO',
    channelId: 'UCTNtRdBAiZtHP9w7JinzfUg',
    name: 'SonyMusicSouthVEVO',
    languages: ['tamil'],
  },
  {
    handle: '@thinkmusicofficial',
    channelId: 'UCLbdVvreihwZRL6kwuEUYsA',
    name: 'Think Music India',
    languages: ['tamil'],
  },
  {
    handle: '@SaregamaTamil',
    channelId: 'UCzee67JnEcuvjErRyWP3GpQ',
    name: 'Saregama Tamil',
    languages: ['tamil'],
  },
  {
    handle: '@MudwayRecords',
    channelId: 'UCXJFfha02RNRfm4PQY_XXzA',
    name: 'Mudway Records',
    languages: ['tamil'],
  },
  {
    handle: '@rsinfotainmentindia',
    channelId: 'UCUjM7AzodC55Dq6BncrsBjA',
    name: 'RS Infotainment',
    languages: ['tamil'],
  },
  {
    handle: '@suntv',
    channelId: 'UCBnxEdpoZwstJqC1yZpOjRA',
    name: 'Sun TV',
    languages: ['tamil'],
  },
  {
    handle: '@apinternational',
    channelId: 'UChtEvBpe2GQkVzzxvMLLUHA',
    name: 'AP International',
    languages: ['tamil'],
  },
  {
    handle: '@apitamilsongs',
    channelId: 'UCRvmlHhjXL25pYAwyUHv1-A',
    name: 'API Tamil Songs',
    languages: ['tamil'],
  },
  {
    handle: '@mastermusiccollectionsongs',
    channelId: 'UC9Al4wJbNcJrQ6f8TIADxgA',
    name: 'Master Music Collection Songs',
    languages: ['tamil'],
  },
  {
    handle: '@AdityaMusicTamil',
    channelId: 'UCo_iDY0qQ4d4ad3zRAZtPsg',
    name: 'Aditya Music Tamil',
    languages: ['tamil'],
  },
  {
    handle: '@ayngaranmusic',
    channelId: 'UCtNRjebs9fLsQf9TZFLhDsg',
    name: 'Ayngaran Music',
    languages: ['tamil'],
  },
  {
    handle: '@RJSAudios',
    channelId: 'UClgDx6XmmYB3PnHuooFPfdw',
    name: 'RJS Audios',
    languages: ['tamil'],
  },
  {
    handle: '@TrackMusicsIndia',
    channelId: 'UCvp0T9hxWARSJmC7i3UtUEQ',
    name: 'Track Musics India',
    languages: ['tamil'],
  },
  {
    handle: '@starmusicoffl',
    channelId: 'UCd460WUL4835Jd7OCEKfUcA',
    name: 'Star Music India',
    languages: ['tamil'],
  },
  {
    handle: '@geminiaudio',
    channelId: 'UCTAnlBGVdOuDDLy3WF_HPyw',
    name: 'Gemini Audio',
    languages: ['tamil'],
  },
  {
    handle: '@SunMusicTamil',
    channelId: 'UCLpTl1OxHZnEOJj8gjAycdw',
    name: 'Sun Music',
    languages: ['tamil'],
  },
  {
    handle: '@NewHits25',
    channelId: 'UCp8ZZhh28g9-KUqwBf6Blug',
    name: 'New Hits',
    languages: ['tamil'],
  },
  {
    handle: '@pyramidmusics',
    channelId: 'UCyyLMu6nnp0w2TaF5_kNBkg',
    name: 'Pyramid Music',
    languages: ['tamil'],
  },
  {
    handle: '@pyramidaudio',
    channelId: 'UCb69SRZkA-QNtp8WX1xFJxQ',
    name: 'Pyramid - Audio',
    languages: ['tamil'],
  },
  {
    handle: '@NewMoviePlex',
    channelId: 'UCH9PqfnRpOCausN3qfaj8pg',
    name: 'New Movie Plex',
    languages: ['tamil'],
  },
  {
    handle: '@TseriesTamil',
    channelId: 'UCAEv0ANkT221wXsTnxFnBsQ',
    name: 'T-Series Tamil',
    languages: ['tamil'],
  },
  {
    handle: '@Bayshore_Audio',
    channelId: 'UCBZTZryjba17yIF_dDdmXTw',
    name: 'Bayshore Records Audio',
    languages: ['tamil'],
  },
  {
    handle: '@4Kcinemasmusic',
    channelId: 'UC6ySCe2c5kSD8O46hbUuxoQ',
    name: '4K Cinemas Music',
    languages: ['tamil'],
  },
  {
    handle: '@wunderbarstudios',
    channelId: 'UCIx3RWYwikMlDiJeCEUbfEA',
    name: 'Wunderbar Films',
    languages: ['tamil'],
  },
  {
    handle: '@thinktapes',
    channelId: 'UCJuP4t9xicMcdP7WTUAQegw',
    name: 'Think Tapes',
    languages: ['tamil'],
  },
  {
    handle: '@NewMusicIndia',
    channelId: 'UClhbqxDAe6Q-GzS6ekJPXqw',
    name: 'New Music India',
    languages: ['tamil'],
  },
  {
    handle: '@RubyTamilBeatsofficial',
    channelId: 'UCcPyw_LjE71W5sOwX01DF1Q',
    name: 'Ruby Tamil Beats',
    languages: ['tamil'],
  },
  {
    handle: '@LahariMusicTamil',
    channelId: 'UCN5cwheKFtBXLQCss18UgpA',
    name: 'Lahari Music Tamil',
    languages: ['tamil'],
  },
  {
    handle: '@AnirudhOfficial',
    channelId: 'UC1mupr-2YbkxQVmcO3ve6SA',
    name: 'Anirudh Ravichander',
    languages: ['tamil'],
  },

  // Malayalam Official Music Video Channels
  {
    handle: '@MalayalamCassettes',
    aliases: ['@MalayalamCassette'],
    channelId: 'UCAD8x8K7FPX0MSgGU0JRUuA',
    name: 'Malayalam Cassettes',
    languages: ['malayalam'],
  },
  {
    handle: '@moneyverserecords',
    channelId: 'UCusav3ISwfr_2gUeTNzRfoA',
    name: 'MONEY VERSE RECORDS',
    languages: ['malayalam'],
  },
  {
    handle: '@SonyMusicMalayalamOfficial',
    channelId: 'UCpJmCkjsJbqIBdvTRx2zt-w',
    name: 'Sony Music Malayalam',
    languages: ['malayalam'],
  },
  {
    handle: '@saregamamalayalam',
    channelId: 'UCoRF8GByEjmM_yHwUGIDGyQ',
    name: 'Saregama Malayalam',
    languages: ['malayalam'],
  },
  {
    handle: '@zeemusicsouth',
    channelId: 'UCLsSLka8jODBozvi5VTQeaQ',
    name: 'Zee Music South',
    languages: ['malayalam'],
  },
  {
    handle: '@EvergreenMovieSongs',
    channelId: 'UCDGWqXdFIxDuvPubLTJk3pA',
    name: 'Evergreen Movie Songs',
    languages: ['malayalam'],
  },
  {
    handle: '@123Musix',
    channelId: 'UC9AifK4X8HU47bac_Sy5JDw',
    name: '123Musix',
    languages: ['malayalam'],
  },
  {
    handle: '@BHAVANASTUDIOS',
    channelId: 'UCPvtzpmgq3fraUXl6lLoK3w',
    name: 'BHAVANA STUDIOS',
    languages: ['malayalam'],
  },
  {
    handle: '@MatineeNowMusix',
    channelId: 'UChYElWptwtPV3PchS3VKGiw',
    name: 'Matinee Now Musix',
    languages: ['malayalam'],
  },
  {
    handle: '@MatineeNow',
    channelId: 'UCN8O3J_z9fdoF1xrYK89uOQ',
    name: 'Matinee Now',
    languages: ['malayalam'],
  },
  {
    handle: '@SainaMusic',
    channelId: 'UCC85L1ZTp5eY-bhd7QBfmgw',
    name: 'Saina Music',
    languages: ['malayalam'],
  },
  {
    handle: '@Hi-FiSongsMalayalam',
    channelId: 'UC6XuAejgPqBJ5t_-_xaeQqg',
    name: 'Hi-Fi Songs',
    languages: ['malayalam'],
  },
  {
    handle: '@EmpireMusic2024',
    channelId: 'UCfV54vvAlpuJaORLf_ChlcQ',
    name: 'EMPIRE MUSIC',
    languages: ['malayalam'],
  },
  {
    handle: '@4KMalayalam',
    channelId: 'UCkGrf97qx8XxYVjlgXqNe8Q',
    name: '4K Malayalam',
    languages: ['malayalam'],
  },
  {
    handle: '@sreemoviesmusic6567',
    channelId: 'UClE-TPA5ccYSdCybdKJXa7w',
    name: 'Sree Movies Music',
    languages: ['malayalam'],
  },
  {
    handle: '@east_coast',
    channelId: 'UC7wr_pLs8KVXkkXWZxHLR0A',
    name: 'East Coast',
    languages: ['malayalam'],
  },
  {
    handle: '@CinemaPaattu',
    channelId: 'UC3hq-Y2L8_bBfc_MbJDr3Rg',
    name: 'Cinema Paattu',
    languages: ['malayalam'],
  },
  {
    handle: '@MalayalamGramaphoneMusic',
    channelId: 'UCl6e6pJXg-Ua9u3gEZqJAxg',
    name: 'Malayalam Gramaphone Music',
    languages: ['malayalam'],
  },
  {
    handle: '@SCubeFilms',
    channelId: 'UCd2MhKpqYpovImh6LbwI80w',
    name: 'Scube Films',
    languages: ['malayalam'],
  },
  {
    handle: '@FireFlyFilmsArtsOfficial',
    channelId: 'UChzbnUthlnY4KyZMreYOMgw',
    name: 'FireFly Films & Arts',
    languages: ['malayalam'],
  },
  {
    handle: '@anusreeproductions',
    channelId: 'UCFwEpCT0lOvK6sqL-0R9RJA',
    name: 'Anusree Productions',
    languages: ['malayalam'],
  },
  {
    handle: '@aksomaniac',
    channelId: 'UCb82h6iJM6eSaWFnTqh2irA',
    name: 'Aksomaniac',
    languages: ['malayalam'],
  },
  {
    handle: '@millenniumprime',
    channelId: 'UC0wvr9euavv-HF-PEm0h_tA',
    name: 'Millennium Prime',
    languages: ['malayalam'],
  },
  {
    handle: '@E4Entertainment',
    channelId: 'UCXcgltdMvm3ph4D6u-wku5g',
    name: 'E4 Entertainment',
    languages: ['malayalam'],
  },
  {
    handle: '@AashirvadCinemasOfficial',
    channelId: 'UC_J44kyEsEB8LPlhfm2Xb4g',
    name: 'Aashirvad Cinemas',
    languages: ['malayalam'],
  },
  {
    handle: '@ManoramaFilmSongs',
    channelId: 'UCqow9MwWxJyKZfWbZ-JFI7Q',
    name: 'Manorama Music Songs',
    languages: ['malayalam'],
  },
  {
    handle: '@GOODWILLENTERTAINMENTS',
    channelId: 'UCq6f9bBWaWTHl0FhH167RgA',
    name: 'GOODWILL ENTERTAINMENTS',
    languages: ['malayalam'],
  },

  // Hindi Official Music Video Channels
  {
    handle: '@tseries',
    channelId: 'UCq-Fj5jknLsUf-MWSy4_brA',
    name: 'T-Series',
    languages: ['hindi'],
  },
  {
    handle: '@SonyMusicIndia',
    channelId: 'UC56gTxNs4f9xZ7Pa2i5xNzg',
    name: 'Sony Music India',
    languages: ['hindi'],
  },
  {
    handle: '@HindiSongsFactory',
    channelId: 'UC23CsoEOmON1W8gYeY_hBLA',
    name: 'Hindi Songs Factory',
    languages: ['hindi'],
  },
  {
    handle: '@prghindiaudio',
    channelId: 'UCigy0uZUtH6V2PAYHftQ4Qg',
    name: 'Prakash Jojawar',
    languages: ['hindi'],
  },
  {
    handle: '@YehDilDeewana',
    channelId: 'UCyF4fQBZiOHzQXHCWDJUeJA',
    name: 'Yeh Dil Deewana',
    languages: ['hindi'],
  },
  {
    handle: '@tipsofficial',
    channelId: 'UCJrDMFOdv1I2k8n9oK_V21w',
    name: 'Tips Official',
    languages: ['hindi'],
  },
  {
    handle: '@tseriesoldisgold',
    channelId: 'UCRm96I5kmb_iGFofE5N691w',
    name: 'T-Series Bollywood Classics',
    languages: ['hindi'],
  },
  {
    handle: '@SaregamaMusic',
    channelId: 'UC_A7K2dXFsTMAciGmnNxy-Q',
    name: 'Saregama Music',
    languages: ['hindi'],
  },
];

const BY_CHANNEL_ID = new Map<string, OfficialVideoChannel>();
const BY_HANDLE = new Map<string, OfficialVideoChannel>();
const BY_NORM_NAME = new Map<string, OfficialVideoChannel>();

function normalizeChannelKey(val: string): string {
  return val.toLowerCase().replace(/[^a-z0-9]/g, '');
}

for (const ch of OFFICIAL_MUSIC_VIDEO_CHANNELS) {
  BY_CHANNEL_ID.set(ch.channelId, ch);
  BY_HANDLE.set(ch.handle.toLowerCase(), ch);
  if (ch.aliases) {
    for (const alias of ch.aliases) {
      BY_HANDLE.set(alias.toLowerCase(), ch);
    }
  }
  const nameKey = normalizeChannelKey(ch.name);
  if (nameKey && !BY_NORM_NAME.has(nameKey)) {
    BY_NORM_NAME.set(nameKey, ch);
  }
}

export const OFFICIAL_MUSIC_VIDEO_CHANNEL_IDS = new Set<string>(BY_CHANNEL_ID.keys());

export function normalizeYouTubeHandle(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().replace(/^\/+/, '');
  if (!cleaned) return undefined;
  const m = cleaned.match(/^(@[a-zA-Z0-9._-]+)/);
  return m ? m[1] : undefined;
}

export function findOfficialVideoChannel(input: {
  channelId?: string | null;
  channelHandle?: string | null;
  channelName?: string | null;
}): { channel: OfficialVideoChannel; matchedBy: 'id' | 'handle' | 'name' } | null {
  if (input.channelId && BY_CHANNEL_ID.has(input.channelId)) {
    return { channel: BY_CHANNEL_ID.get(input.channelId)!, matchedBy: 'id' };
  }

  const normHandle = normalizeYouTubeHandle(input.channelHandle)?.toLowerCase();
  if (normHandle && BY_HANDLE.has(normHandle)) {
    return { channel: BY_HANDLE.get(normHandle)!, matchedBy: 'handle' };
  }

  if (input.channelName) {
    const key = normalizeChannelKey(input.channelName);
    if (key && BY_NORM_NAME.has(key)) {
      return { channel: BY_NORM_NAME.get(key)!, matchedBy: 'name' };
    }
  }

  return null;
}

export function isOfficialChannelForLanguage(
  channel: OfficialVideoChannel,
  language?: string | null
): boolean {
  if (!language) return false;
  const lang = language.trim().toLowerCase() as OfficialVideoLanguage;
  return channel.languages.includes(lang);
}

export function getOfficialChannelsByLanguage(
  language?: string | null
): OfficialVideoChannel[] {
  if (!language) return OFFICIAL_MUSIC_VIDEO_CHANNELS;
  const lang = language.trim().toLowerCase() as OfficialVideoLanguage;
  if (lang !== 'tamil' && lang !== 'malayalam' && lang !== 'hindi') {
    return OFFICIAL_MUSIC_VIDEO_CHANNELS;
  }
  return OFFICIAL_MUSIC_VIDEO_CHANNELS.filter((c) => c.languages.includes(lang));
}
