-- Store report photos in Cloudinary; persist their secure URLs instead of a local path.
ALTER TABLE reports ADD COLUMN IF NOT EXISTS photo_url TEXT;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS thumb_url TEXT;

-- Legacy local photo paths can no longer be served once storage moves to Cloudinary.
ALTER TABLE reports DROP COLUMN IF EXISTS photo_path;
