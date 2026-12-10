import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';

/**
 * Renders HTML to a PDF and opens the system share sheet (WhatsApp, Mail, Save to Files...).
 * On web (visual-check build only) it opens the browser print dialog instead.
 */
export async function sharePdf(html: string, dialogTitle: string): Promise<void> {
  if (Platform.OS === 'web') {
    await Print.printAsync({ html });
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle, UTI: 'com.adobe.pdf' });
  } else {
    // Sharing is unavailable on some Android work profiles; printing still lets the user save a PDF
    await Print.printAsync({ uri });
  }
}

/** Plain-text share (shows the native share sheet; WhatsApp friendly). */
export async function shareText(message: string, title: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof navigator !== 'undefined' && 'clipboard' in navigator) await navigator.clipboard.writeText(message);
    return;
  }
  await Share.share({ message, title });
}
