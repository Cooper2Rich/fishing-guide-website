-- Prefix search remains indexed and every page uses a stable creation/id cursor.
CREATE INDEX inquiries_search_name ON inquiries(archived, lower(name), created_at DESC, id DESC);
CREATE INDEX inquiries_search_email ON inquiries(archived, lower(email), created_at DESC, id DESC);
CREATE INDEX inquiries_search_reference ON inquiries(archived, lower(reference), created_at DESC, id DESC);
