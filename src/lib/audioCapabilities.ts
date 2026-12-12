export interface CodecSupportDetail {
  id: 'eac3' | 'ac4-l3' | 'ac4-l4' | 'truehd' | 'flac' | 'aac';
  label: string;
  codecTag: string;
  supported: boolean;
  smooth: boolean;
  powerEfficient: boolean;
  via: 'mediaCapabilities' | 'canPlayType' | 'none';
  note: string;
}

export interface AudioCapabilityReport {
  codecs: CodecSupportDetail[];
  maxChannelCount: number;
  activeChannelCount: number;
  surroundHardwareDetected: boolean;
  gaplessDualDeckSupported: boolean;
  checkedAt: number;
}

const CODEC_PROBES: Array<{
  id: CodecSupportDetail['id'];
  label: string;
  codecTag: string;
  contentTypes: string[];
  noteSupported: string;
  noteUnsupported: string;
}> = [
  {
    id: 'eac3',
    label: 'Dolby Digital Plus (E-AC-3)',
    codecTag: 'ec-3',
    contentTypes: ['audio/mp4; codecs="ec-3"', 'audio/eac3'],
    noteSupported: 'Native OS/browser E-AC-3 decoder available',
    noteUnsupported: 'Requires OS, Smart TV, or HDMI/AVR decoder; Web Audio Dolby DSP active',
  },
  {
    id: 'ac4-l3',
    label: 'Dolby AC-4 (Level 3)',
    codecTag: 'ac-4.02.01.03',
    contentTypes: ['audio/mp4; codecs="ac-4.02.01.03"', 'audio/mp4; codecs="ac-4"'],
    noteSupported: 'Native AC-4 Level 3 hardware/OS decoder available',
    noteUnsupported: 'Requires OS/TV/AVR AC-4 Level 3 pipeline; Web Audio Dolby DSP active',
  },
  {
    id: 'ac4-l4',
    label: 'Dolby AC-4 (Level 4)',
    codecTag: 'ac-4.02.01.04',
    contentTypes: ['audio/mp4; codecs="ac-4.02.01.04"'],
    noteSupported: 'Native AC-4 Level 4 immersive decoder available',
    noteUnsupported: 'Requires OS/TV/AVR AC-4 Level 4 pipeline; Web Audio Dolby DSP active',
  },
  {
    id: 'truehd',
    label: 'Dolby TrueHD (MLP Lossless)',
    codecTag: 'mlpa',
    contentTypes: ['audio/mp4; codecs="mlpa"', 'audio/truehd'],
    noteSupported: 'Native TrueHD / MLP bitstream decoder available',
    noteUnsupported: 'Requires HDMI/AVR or native TrueHD passthrough; local FLAC/WAV lossless supported',
  },
  {
    id: 'flac',
    label: 'FLAC Lossless',
    codecTag: 'flac',
    contentTypes: ['audio/flac', 'audio/mp4; codecs="flac"'],
    noteSupported: 'Browser decodes lossless FLAC natively',
    noteUnsupported: 'FLAC decoder not exposed by this browser',
  },
  {
    id: 'aac',
    label: 'AAC-LC Stream',
    codecTag: 'mp4a.40.2',
    contentTypes: ['audio/mp4; codecs="mp4a.40.2"', 'audio/aac'],
    noteSupported: 'Native AAC-LC streaming decoder active',
    noteUnsupported: 'AAC-LC decoder unavailable',
  },
];

async function testContentType(
  contentType: string,
  probeAudio: HTMLAudioElement
): Promise<{ supported: boolean; smooth: boolean; powerEfficient: boolean; via: 'mediaCapabilities' | 'canPlayType' | 'none' }> {
  if (typeof navigator !== 'undefined' && navigator.mediaCapabilities?.decodingInfo) {
    try {
      const result = await navigator.mediaCapabilities.decodingInfo({
        type: 'file',
        audio: {
          contentType,
          channels: contentType.includes('ec-3') || contentType.includes('ac-4') || contentType.includes('mlpa') ? '6' : '2',
        },
      });
      if (result.supported) {
        return {
          supported: true,
          smooth: Boolean(result.smooth),
          powerEfficient: Boolean(result.powerEfficient),
          via: 'mediaCapabilities',
        };
      }
    } catch {
      // Fall through to HTMLAudioElement.canPlayType
    }
  }

  try {
    const can = probeAudio.canPlayType(contentType);
    if (can === 'probably' || can === 'maybe') {
      return {
        supported: true,
        smooth: can === 'probably',
        powerEfficient: false,
        via: 'canPlayType',
      };
    }
  } catch {
    // Ignore invalid MIME probe errors
  }

  return {
    supported: false,
    smooth: false,
    powerEfficient: false,
    via: 'none',
  };
}

export async function probeAudioCapabilities(
  hardwareChannels?: { channelCount: number; maxChannelCount: number }
): Promise<AudioCapabilityReport> {
  const probeAudio = document.createElement('audio');
  const codecs: CodecSupportDetail[] = [];

  for (const spec of CODEC_PROBES) {
    let best: {
      supported: boolean;
      smooth: boolean;
      powerEfficient: boolean;
      via: 'mediaCapabilities' | 'canPlayType' | 'none';
    } = { supported: false, smooth: false, powerEfficient: false, via: 'none' };

    for (const ct of spec.contentTypes) {
      const res = await testContentType(ct, probeAudio);
      if (res.supported) {
        best = res;
        break;
      }
    }

    codecs.push({
      id: spec.id,
      label: spec.label,
      codecTag: spec.codecTag,
      supported: best.supported,
      smooth: best.smooth,
      powerEfficient: best.powerEfficient,
      via: best.via,
      note: best.supported ? spec.noteSupported : spec.noteUnsupported,
    });
  }

  let maxChannelCount = hardwareChannels?.maxChannelCount || 2;
  let activeChannelCount = hardwareChannels?.channelCount || 2;

  if (!hardwareChannels && typeof window !== 'undefined') {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const tempCtx = new AudioCtx();
        maxChannelCount = Math.max(2, tempCtx.destination.maxChannelCount || 2);
        activeChannelCount = tempCtx.destination.channelCount || 2;
        tempCtx.close().catch(() => {});
      }
    } catch {
      // Keep default stereo 2ch
    }
  }

  return {
    codecs,
    maxChannelCount,
    activeChannelCount,
    surroundHardwareDetected: maxChannelCount > 2,
    gaplessDualDeckSupported: true,
    checkedAt: Date.now(),
  };
}
