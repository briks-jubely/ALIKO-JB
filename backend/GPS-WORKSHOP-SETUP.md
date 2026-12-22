# GPS na Workshop: setup ya hatua inayofuata

## Data flow

Tracker ya gari (Teltonika, Concox/Jimi, Queclink, Ruptela, n.k.) hutuma protocol yake kwa Traccar. Traccar hufasiri protocol na kutuma JSON kwa `/api/gps/traccar`. ALIKO-JB huthibitisha bearer token, hutafuta gari kwa `trackerImei` au `traccarDeviceId`, hukataa coordinates/time zisizo sahihi, kisha huhifadhi mahali pa sasa na historia kwenye Firestore. Ramani inasoma location ya sasa kutoka `vehicles/{vehicleId}`.

Traccar inaunga mkono vifaa/protocol nyingi; port na usanidi hutegemea modeli ya tracker. Hakuna usanidi mmoja unaofanya kazi kwa kila kifaa. Angalia [orodha ya vifaa vinavyoungwa mkono](https://www.traccar.org/devices/).

## Mahitaji kabla ya kupokea tracker halisi

1. Chagua modeli ya GPS tracker na SIM/data plan; hakikisha kifaa kinatuma kwa Traccar na kina IMEI/unique ID.
2. Weka Traccar server inayofikika kutoka internet na uweke protocol/port ya modeli hiyo.
3. Cloud Run backend inahitaji `firebase-admin`, runtime service account yenye `roles/datastore.user`, na Secret Manager secret `aliko-jb-gps-token` yenye random token ndefu. Tumia service account tofauti na ya browser/frontend.
4. Build na deploy service tofauti ya `aliko-jb-gps-ingest` kwa `backend/cloudbuild.yaml`; Dockerfile hujenga frontend yenyewe. Weka substitution `_GPS_RUNTIME_SERVICE_ACCOUNT` kuwa email ya service account.
5. Weka URL ya Cloud Run na token hiyo kwenye Traccar server config kama `forward.url` na `forward.header=Authorization: Bearer <TOKEN>`, kisha `forward.type=json`. Traccar docs: [position forwarding](https://www.traccar.org/forward/) na [configuration reference](https://www.traccar.org/configuration-file/).
6. Sajili gari ALIKO-JB. Weka IMEI kwenye `Tracker IMEI` au Traccar numeric Device ID kwenye `Traccar Device ID`. Traccar JSON `deviceId` ni ID ya Traccar; IMEI/uniqueId ni ID tofauti.
7. Test `/healthz`, test bearer token, test tracker, kisha hakikisha `vehicles.location`, `lastUpdatedAt`, `locationSource` na `gpsPositions`.

Endpoint ya webhook imefungwa kwa token inayolinganishwa constant-time; kuwa na token pekee hakuthibitishi modeli/serial ya tracker, ndiyo maana kila kifaa lazima pia kiwe kimefungamanishwa na gari moja tu. Badilisha token ikivuja. Endpoint ya umma inakubali positions hadi 100 kwa request.

## Workshop na vikumbusho

Admin anajaza profile ya gari: VIN, injini, transmission, odometer na tracker mapping. Admin pia huweka ratiba ya aina yoyote ya service, interval ya km/miezi na tarehe/odometer inayofuata. Hii inaruhusu engine oil/filter, gearbox oil/filter, brake fluid, coolant, filters, plugs, belts, brakes, tires na huduma nyingine kuwekwa tofauti kwa kila gari. Mfumo hauweki mileage ya kubuni: thibitisha interval kutoka owner manual/service schedule ya make/model/engine husika.

Ratiba ikifika tarehe ya due au ndani ya siku 30, au odometer inapofikia km inayofuata, huonekana kama due kwenye Workshop. Rekodi ikihifadhiwa, historia huongezeka na due inayofuata huhesabiwa kwa interval iliyowekwa. Hii ni reminder ya ndani ya app; push/SMS/email reminder gari/app ikiwa imefungwa inahitaji scheduler/Cloud Function na channel ya notification ambayo bado haijaunganishwa.

Dereva anatuma repair report; admin/wahusika wanaona kwenye work queue na wanaweza kujibu kwenye thread ya ombi na kubadilisha status. Ujumbe unahifadhiwa tofauti na hauwezi kuhaririwa/kufutwa baada ya kutumwa.

## Local development

Backend package inahitaji `firebase-admin`. Endesha `npm.cmd install --prefix backend` ili kusasisha dependencies kabla ya ku-run backend. Deploy kwa `gcloud builds submit --config backend/cloudbuild.yaml --substitutions=_GPS_RUNTIME_SERVICE_ACCOUNT=aliko-gps-runtime@PROJECT_ID.iam.gserviceaccount.com` ukibadilisha `PROJECT_ID`. Hakikisha service account imepewa `roles/datastore.user` na `roles/secretmanager.secretAccessor` kwa secret hii, na Cloud Run inaweza kusoma secret `aliko-jb-gps-token`. Utekelezaji wa current local file bado haujapokea tracker hadi backend iwe deployed na Traccar i-configurewe.
