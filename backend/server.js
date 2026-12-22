const express = require('express');
const path = require('path');
const crypto = require('crypto');
const admin = require('firebase-admin');

admin.initializeApp({ credential: admin.credential.applicationDefault() });
const db = admin.firestore();
const app = express();
const port = process.env.PORT || 8081;
const webhookToken = process.env.GPS_WEBHOOK_TOKEN || '';

app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

function validToken(value) {
  if (!webhookToken || typeof value !== 'string') return false;
  const expected = Buffer.from(webhookToken);
  const received = Buffer.from(value);
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

function positionTime(position) {
  const value = position.fixTime || position.deviceTime || position.serverTime;
  const parsed = value ? new Date(value) : new Date();
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function findVehicle(position) {
  const uniqueId = String(position.uniqueId || position.imei || position.attributes?.uniqueId || '').trim();
  const traccarDeviceId = String(position.deviceId ?? '').trim();
  if (uniqueId) {
    const byImei = await db.collection('vehicles').where('trackerImei', '==', uniqueId).limit(2).get();
    if (byImei.size === 1) return byImei.docs[0];
    if (byImei.size > 1) throw new Error('Tracker unique ID is assigned to multiple vehicles');
  }
  if (traccarDeviceId) {
    const byDevice = await db.collection('vehicles').where('traccarDeviceId', '==', traccarDeviceId).limit(2).get();
    if (byDevice.size === 1) return byDevice.docs[0];
    if (byDevice.size > 1) throw new Error('Traccar device ID is assigned to multiple vehicles');
  }
  return null;
}

async function acceptPosition(position) {
  if (!position || typeof position !== 'object') return { accepted: false, reason: 'invalid_position' };
  const latitude = Number(position.latitude ?? position.lat);
  const longitude = Number(position.longitude ?? position.lng);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180 || position.valid === false) {
    return { accepted: false, reason: 'invalid_coordinates' };
  }
  const fixTime = positionTime(position);
  if (!fixTime || fixTime.getTime() > Date.now() + 5 * 60_000 || fixTime.getTime() < Date.now() - 48 * 60 * 60_000) {
    return { accepted: false, reason: 'stale_or_invalid_time' };
  }
  const vehicle = await findVehicle(position);
  if (!vehicle) return { accepted: false, reason: 'unregistered_tracker' };
  const rawSpeed = Number(position.speed || 0);
  // Traccar JSON exports speed in knots; convert to km/h for ALIKO-JB.
  const speedKmh = Math.max(0, Math.round(rawSpeed * 1.852));
  const location = { lat: latitude, lng: longitude };
  const receivedAt = admin.firestore.FieldValue.serverTimestamp();
  const update = {
    location,
    speed: speedKmh,
    status: 'online',
    locationSource: 'traccar',
    gpsDeviceId: String(position.deviceId ?? ''),
    lastUpdatedAt: admin.firestore.Timestamp.fromDate(fixTime),
    gpsReceivedAt: receivedAt,
  };
  // Use only an explicitly normalized odometerKm attribute. Device-specific
  // totalDistance values may be trip distance or meters and are unsafe to assume.
  const trackerOdometerKm = Number(position.attributes?.odometerKm);
  if (Number.isFinite(trackerOdometerKm) && trackerOdometerKm >= 0 && trackerOdometerKm > Number(vehicle.data().odometerKm || 0)) update.odometerKm = trackerOdometerKm;
  await vehicle.ref.update(update);
  await db.collection('gpsPositions').add({
    vehicleId: vehicle.id,
    plate: vehicle.data().plate || '',
    location,
    speedKmh,
    course: Number.isFinite(Number(position.course)) ? Number(position.course) : null,
    fixTime: admin.firestore.Timestamp.fromDate(fixTime),
    receivedAt,
    source: 'traccar',
  });
  return { accepted: true, vehicleId: vehicle.id };
}

app.get('/healthz', (_req, res) => res.json({ ok: true, service: 'aliko-jb-gps-ingest' }));
app.post('/api/gps/traccar', async (req, res) => {
  const header = req.get('authorization') || '';
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : req.get('x-aliko-gps-token');
  if (!validToken(supplied)) return res.status(401).json({ error: 'unauthorized' });
  const positions = Array.isArray(req.body) ? req.body : [req.body];
  if (positions.length > 100) return res.status(413).json({ error: 'too_many_positions' });
  const results = [];
  for (const position of positions) {
    try { results.push(await acceptPosition(position)); }
    catch (error) { console.error('GPS position rejected:', error.message); results.push({ accepted: false, reason: 'processing_error' }); }
  }
  return res.status(202).json({ received: positions.length, accepted: results.filter((item) => item.accepted).length, results });
});

app.use(express.static(path.join(__dirname, '../dist')));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, '../dist/index.html')));
app.listen(port, () => console.log(`ALIKO-JB backend listening on ${port}`));
