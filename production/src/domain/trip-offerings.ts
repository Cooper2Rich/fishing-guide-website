export type TripLake = Readonly<{ id: string; name: string; seasonReview?: true }>;
export type TripSeason = Readonly<{ lake: string; open: boolean; startsOn: string; endsOn: string; approach: string; equipment: string }>;
export type TripPhoto = Readonly<{
  kind: 'bundled' | 'asset'; key: string; alt: string; credit: string; permission: boolean;
}>;
export type TripDetails = Readonly<{
  name: string; description: string; lakes: readonly TripLake[];
  halfDay: number | null; fullDay: number | null; appointment: number | null; meetingArea: string;
  seasonMode: 'year-round' | 'seasonal' | 'unset'; seasons: readonly TripSeason[]; photo: TripPhoto | null;
}>;
export type TripOffering = TripDetails & Readonly<{
  id: string; kind: 'fishing' | 'electronics'; state: 'draft' | 'published' | 'unpublished' | 'removed'; version: number;
}>;
export type TripCatalog = Readonly<{ version: number; thirdAnglerCents: number; offerings: readonly TripOffering[] }>;

export const publishedTrips = (catalog: TripCatalog | undefined | null) => catalog?.offerings.filter(trip => trip.state === 'published') ?? [];
export const openTripSeasons = (trip: TripOffering) => trip.seasons.filter(season =>
  season.open && trip.lakes.some(lake => lake.id === season.lake && !lake.seasonReview));
export const tripPath = (id: string) => '/book-a-trip/trips/' + encodeURIComponent(id);
export const tripPhotoPath = (trip: TripOffering) => trip.photo
  ? '/media/trips/' + encodeURIComponent(trip.id) + '/' + trip.version + '/' + encodeURIComponent(trip.photo.key) : '';
