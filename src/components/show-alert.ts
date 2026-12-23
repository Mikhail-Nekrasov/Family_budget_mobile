import { Alert, Platform } from 'react-native';

// Native Alert has no hyphenation option. Leave spaces as line-break opportunities.
export function wholeWords(text: string) {
  if (Platform.OS !== 'ios') return text;
  return text.replace(/[A-Za-zÀ-ÖØ-öø-ÿĀ-žА-Яа-яЁёẠ-ỹ]{4,}/g, word => Array.from(word).join('\u2060'));
}

export function showAlert(...args: Parameters<typeof Alert.alert>) {
  const [title, body, buttons, options] = args;
  if (!buttons || buttons.length < 2) return Alert.alert(...args);
  Alert.alert(title && wholeWords(title), body && wholeWords(body), buttons, options);
}
