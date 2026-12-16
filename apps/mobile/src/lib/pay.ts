import { router, type Href } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { Linking, Platform } from 'react-native'
import { checkoutUrls } from './store'

/** Opens a server page (checkout, PDF, video). On web this is a normal window, so checkout can close itself. */
export const openUrl = async (url: string) => {
  if (/^(tel|mailto):/.test(url)) return void (await Linking.openURL(url))
  if (Platform.OS !== 'web') return void (await WebBrowser.openBrowserAsync(url))
  if (!window.open(url, '_blank')) throw new Error('Your browser blocked the new window. Allow pop-ups for this site and try again.')
}
/** Starts the hosted checkout, then waits on a screen that asks the server for the outcome. */
export const checkout = async (p: { paymentId: string; checkoutUrl: string }, replace = false) => {
  checkoutUrls.set(p.paymentId, p.checkoutUrl)
  const opening = openUrl(p.checkoutUrl).catch(() => {}) // The waiting screen has a button if this was blocked.
  const to = `/payment/${p.paymentId}` as Href
  if (replace) router.replace(to)
  else router.push(to)
  await opening
}
