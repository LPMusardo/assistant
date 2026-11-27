import type { SttProviderId } from '@/shared/config';
import type { SpeechRecognizer } from './speech-recognizer';
import { WebSpeechRecognizer } from './web-speech.recognizer';

export function createRecognizer(id: SttProviderId): SpeechRecognizer {
  switch (id) {
    case 'web-speech':
      return new WebSpeechRecognizer();
  }
}
