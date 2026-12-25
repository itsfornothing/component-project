'use strict';

const { v2: cloudinary } = require('cloudinary');

const REPORT_FOLDER = 'civic-link/reports';
const SAFE_REPORT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/**
 * Builds the deterministic Cloudinary public_id for a report asset.
 * @param {string} reportId
 * @param {'original'|'thumb'} variant
 * @returns {string}
 */
function buildPublicId(reportId, variant) {
  if (typeof reportId !== 'string' || !SAFE_REPORT_ID.test(reportId)) {
    throw new Error('Invalid reportId for Cloudinary upload');
  }
  return `${REPORT_FOLDER}/${reportId}/${variant}`;
}

/**
 * Configures Cloudinary from environment variables.
 * Called once at startup from server.js.
 */
function configureCloudinary() {
  const required = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

/**
 * Uploads an image buffer to Cloudinary.
 *
 * @param {Buffer} buffer - Raw image buffer (JPEG or PNG)
 * @param {string} reportId - Used as the public_id so the asset is findable
 * @param {'original'|'thumb'} variant - 'original' or 'thumb'
 * @returns {Promise<string>} Secure Cloudinary URL
 */
async function uploadImage(buffer, reportId, variant = 'original') {
  const publicId = buildPublicId(reportId, variant);

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        upload_preset: process.env.CLOUDINARY_UPLOAD_PRESET || 'ml_default',
        overwrite: true,
        resource_type: 'image',
        // Strip any remaining metadata (EXIF/GPS) at the storage layer.
        exif: false,
        image_metadata: false,
      },
      (error, result) => {
        if (error) return reject(error);
        if (!result || typeof result.secure_url !== 'string' || !result.secure_url) {
          return reject(new Error('Cloudinary upload returned no secure URL'));
        }
        return resolve(result.secure_url);
      }
    );
    uploadStream.on('error', reject);
    uploadStream.end(buffer);
  });
}

/**
 * Deletes both original and thumb assets for a report from Cloudinary.
 * Best-effort: never throws.
 * @param {string} reportId
 */
async function deleteImages(reportId) {
  let publicIds;
  try {
    publicIds = [buildPublicId(reportId, 'original'), buildPublicId(reportId, 'thumb')];
  } catch {
    return;
  }

  await Promise.allSettled(
    publicIds.map((publicId) => cloudinary.uploader.destroy(publicId, { invalidate: true }))
  );
}

module.exports = { configureCloudinary, uploadImage, deleteImages };
