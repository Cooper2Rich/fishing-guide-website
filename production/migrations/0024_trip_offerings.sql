CREATE TABLE trip_catalog (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  version INTEGER NOT NULL CHECK (version >= 1),
  third_angler_cents INTEGER NOT NULL CHECK (third_angler_cents BETWEEN 0 AND 9007199254740991)
) STRICT;

CREATE TABLE trip_offerings (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) BETWEEN 1 AND 40),
  kind TEXT NOT NULL CHECK (kind IN ('fishing','electronics')),
  state TEXT NOT NULL CHECK (state IN ('draft','published','unpublished','removed')),
  version INTEGER NOT NULL CHECK (version >= 1),
  details_json TEXT NOT NULL CHECK(json_type(details_json) = 'object'),
  asset_id TEXT REFERENCES assets(id),
  updated_by TEXT REFERENCES administrators(id),
  updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX trip_offerings_state ON trip_offerings(state,id);
CREATE INDEX trip_offerings_current_order ON trip_offerings(updated_at,id) WHERE state <> 'removed';

ALTER TABLE testimonial_uploads ADD COLUMN trip_draft_json TEXT
  CHECK(trip_draft_json IS NULL OR (json_type(trip_draft_json)='object' AND length(CAST(trip_draft_json AS BLOB))<=16384));
CREATE UNIQUE INDEX trip_photo_pending_editor ON testimonial_uploads(environment,actor_id,content_id)
  WHERE trip_draft_json IS NOT NULL AND state IN ('reserved','stored');

CREATE TABLE trip_offering_revisions (
  trip_id TEXT NOT NULL REFERENCES trip_offerings(id),
  version INTEGER NOT NULL CHECK (version >= 1),
  state TEXT NOT NULL CHECK (state IN ('draft','published','unpublished','removed')),
  details_json TEXT NOT NULL CHECK(json_type(details_json) = 'object'),
  asset_id TEXT REFERENCES assets(id),
  updated_by TEXT REFERENCES administrators(id),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (trip_id,version)
) STRICT;
CREATE TRIGGER trip_offering_revision_immutable BEFORE UPDATE ON trip_offering_revisions
BEGIN SELECT RAISE(ABORT,'Trip revisions are immutable'); END;
CREATE TRIGGER trip_offering_revision_retained BEFORE DELETE ON trip_offering_revisions
BEGIN SELECT RAISE(ABORT,'Trip revisions are retained'); END;

INSERT INTO trip_catalog
SELECT 1,1,COALESCE(json_extract(p.rates_json,'$.extraOne'),7500)
FROM current_prices c LEFT JOIN price_versions p ON p.id=c.price_version_id;

WITH seed(id,kind,name,description,lakes,mode,meeting,half,full,appointment,photo,alt,credit) AS (
  VALUES
  ('bass','fishing','Bass','Target bass with guide-provided rods, tackle and artificial lures. Learn techniques for East Texas water.',
    '[{"id":"lake-athens","name":"Lake Athens"},{"id":"cedar-creek","name":"Cedar Creek Reservoir"},{"id":"purtis-creek","name":"Purtis Creek State Park Lake"}]',
    'year-round','','bassHalf','bassFull',NULL,'lake-athens.jpg','Sunrise over Lake Athens','Nicolas Henderson · CC BY 2.0'),
  ('crappie','fishing','Crappie','Fish brush piles with live bait on a seasonal family outing. Rods and live bait are provided.',
    '[{"id":"lake-athens","name":"Lake Athens"},{"id":"cedar-creek","name":"Cedar Creek Reservoir"}]',
    'seasonal','','crappieHalf','crappieFull',NULL,'family-fishing.jpg','A family fishing together from a boat','Water Sports Foundation photo library'),
  ('white-bass-hybrids','fishing','White bass / hybrids','Bring the family for a seasonal outing targeting white bass and hybrids.',
    '[{"id":"cedar-creek","name":"Cedar Creek Reservoir"}]',
    'seasonal','','hybridsHalf',NULL,NULL,'cedar-creek.jpg','Open water at Cedar Creek Reservoir','Brent Eckley / Quickpics.net · CC BY 2.0'),
  ('electronics','electronics','Electronics set-up','Tyson comes aboard your boat to tune your fishing electronics.',
    '[]','year-round','Athens area',NULL,NULL,'electronics','lake-athens.jpg','Lake Athens near the appointment area','Nicolas Henderson · CC BY 2.0')
)
INSERT INTO trip_offerings
SELECT seed.id,kind,'published',1,json_object(
  'name',name,'description',description,'lakes',json(lakes),'seasonMode',mode,'meetingArea',meeting,
  'halfDay',CASE WHEN half IS NOT NULL THEN COALESCE(json_extract(p.rates_json,'$.base.'||half),30000) END,
  'fullDay',CASE WHEN full IS NOT NULL THEN COALESCE(json_extract(p.rates_json,'$.base.'||full),65000) END,
  'appointment',CASE WHEN appointment IS NOT NULL THEN COALESCE(json_extract(p.rates_json,'$.base.'||appointment),20000) END,
  'seasons',json(COALESCE((SELECT json_group_array(json(value)) FROM json_each(r.configuration_json) WHERE json_extract(value,'$.species')=seed.id),'[]')),
  'photo',json_object('kind','bundled','key',photo,'alt',alt,'credit',credit,'permission',json('true'))
),NULL,NULL,0
FROM seed CROSS JOIN current_prices c CROSS JOIN current_service_readiness s
LEFT JOIN price_versions p ON p.id=c.price_version_id
LEFT JOIN service_readiness_versions r ON r.id=s.version_id;

INSERT INTO trip_offering_revisions
SELECT id,version,state,details_json,asset_id,updated_by,updated_at FROM trip_offerings;
