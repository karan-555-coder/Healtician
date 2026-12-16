import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { api } from './api'

/** Needs an EAS project id, which only a real build has. Loaded lazily because Expo Go lacks it on Android. */
export const enablePush = async () => {
  if (Platform.OS === 'web') throw new Error('Push notifications work in the phone app. On the web, alerts show up inside the app.')
  const projectId = Constants.expoConfig?.extra?.eas?.projectId
  if (!projectId) throw new Error('Push notifications need an installed build of this app. Alerts still show up inside the app.')
  const N = await import('expo-notifications')
  if (Platform.OS === 'android') await N.setNotificationChannelAsync('default', { name: 'Updates', importance: N.AndroidImportance.DEFAULT })
  if (!(await N.requestPermissionsAsync()).granted) throw new Error('Allow notifications for this app in your phone settings first.')
  await api.post('/me/push-token', { token: (await N.getExpoPushTokenAsync({ projectId })).data, platform: Platform.OS })
}
