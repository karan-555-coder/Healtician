export interface Pt { lat: number; lng: number }
export interface MapProps { center: Pt; dest?: Pt | null; collector?: Pt | null; pin?: Pt | null; onPick?: (p: Pt) => void; height?: number; zoom?: number; label: string }
export const mapState = (p: MapProps) => JSON.stringify({ dest: p.dest ?? null, collector: p.collector ?? null, pin: p.pin ?? null })
/** Leaflet with OpenStreetMap tiles. Positions arrive by message, so the map never reloads while someone moves. */
export const mapHtml = (p: MapProps) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><meta name="referrer" content="strict-origin-when-cross-origin"><title>Map</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<style>html,body,#m{height:100%;margin:0;background:#dfe9e7}.p{width:34px;height:34px;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 8px #0005;display:grid;place-items:center;font-size:17px}#e{display:none;position:absolute;inset:0;place-items:center;font:15px system-ui;color:#4c6664;text-align:center;padding:20px}</style>
<div id="m"></div><div id="e">The map could not load. Check your connection.</div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<script>if(!window.L){document.getElementById('e').style.display='grid'}else{
var m=L.map('m',{zoomControl:${!!p.onPick}}).setView([${p.center.lat},${p.center.lng}],${p.zoom ?? 13});
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(m);
var icon=function(c,t){return L.divIcon({className:'',iconSize:[40,40],iconAnchor:[20,20],html:'<div class="p" style="background:'+c+'">'+t+'</div>'})};
var k={},fit=0,last='';
function put(n,q,i){if(!q){if(k[n]){m.removeLayer(k[n]);delete k[n]}return}if(k[n])k[n].setLatLng([q.lat,q.lng]);else k[n]=L.marker([q.lat,q.lng],{icon:i}).addTo(m)}
window.up=function(s){put('dest',s.dest,icon('#10302E','🏠'));put('collector',s.collector,icon('#0B7A75','🛵'));put('pin',s.pin,icon('#C9533A','📍'));
if(s.dest&&s.collector&&!fit){fit=1;m.fitBounds([[s.dest.lat,s.dest.lng],[s.collector.lat,s.collector.lng]],{padding:[50,50],maxZoom:15})}
if(s.pin){var q=s.pin.lat+','+s.pin.lng;if(q!==last){last=q;m.setView([s.pin.lat,s.pin.lng],Math.max(m.getZoom(),15))}}};
window.addEventListener('message',function(e){if(e.data&&e.data.map)up(e.data.map)});up(${mapState(p)});
${p.onPick ? "m.on('click',function(e){var q=JSON.stringify({pick:{lat:e.latlng.lat,lng:e.latlng.lng}});if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(q);else parent.postMessage(q,'*')});" : ''}}</script></html>`
