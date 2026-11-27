import type { TtsProviderId } from '@/shared/config';
import { ChromeTtsSynthesizer } from './chrome-tts.synthesizer';
import type { SpeechSynthesizer } from './speech-synthesizer';

export function createSynthesizer(id: TtsProviderId): SpeechSynthesizer {
  switch (id) {
    case 'chrome-tts':
      return new ChromeTtsSynthesizer();
  }
}
