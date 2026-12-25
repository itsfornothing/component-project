'use strict';

/**
 * Unit tests for src/services/cloudinary.service.js
 *
 * Validates: Cloudinary configuration, upload options/IDs, URL handling,
 * and best-effort deletion.
 */

jest.mock('cloudinary', () => ({
  v2: {
    config: jest.fn(),
    uploader: {
      upload_stream: jest.fn(),
      destroy: jest.fn(),
    },
  },
}));

const { v2: cloudinary } = require('cloudinary');
const {
  configureCloudinary,
  uploadImage,
  deleteImages,
} = require('../src/services/cloudinary.service');

function mockUploadStream(behavior) {
  cloudinary.uploader.upload_stream.mockImplementation((options, callback) => {
    const handlers = {};
    return {
      on(event, handler) {
        handlers[event] = handler;
        return this;
      },
      end(buffer) {
        behavior({ options, callback, buffer, handlers });
      },
    };
  });
}

describe('configureCloudinary', () => {
  let originalEnv;

  beforeEach(() => {
    originalEnv = { ...process.env };
    cloudinary.config.mockReset();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('configures the SDK with secure URLs from required environment variables', () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
    process.env.CLOUDINARY_API_KEY = 'test-key';
    process.env.CLOUDINARY_API_SECRET = 'test-secret';

    configureCloudinary();

    expect(cloudinary.config).toHaveBeenCalledWith({
      cloud_name: 'test-cloud',
      api_key: 'test-key',
      api_secret: 'test-secret',
      secure: true,
    });
  });

  it('fails fast when required environment variables are missing', () => {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;

    expect(() => configureCloudinary()).toThrow(/CLOUDINARY_CLOUD_NAME/);
    expect(cloudinary.config).not.toHaveBeenCalled();
  });
});

describe('uploadImage', () => {
  beforeEach(() => {
    cloudinary.uploader.upload_stream.mockReset();
    process.env.CLOUDINARY_UPLOAD_PRESET = 'ml_default';
  });

  it('uploads with a deterministic public_id and no duplicate folder prefix', async () => {
    let captured;
    mockUploadStream(({ options, callback, buffer }) => {
      captured = { options, buffer };
      callback(null, { secure_url: 'https://res.cloudinary.com/test/original.jpg' });
    });

    const buffer = Buffer.from('image-bytes');
    const url = await uploadImage(buffer, 'report-123', 'original');

    expect(url).toBe('https://res.cloudinary.com/test/original.jpg');
    expect(captured.buffer).toBe(buffer);
    expect(captured.options).toMatchObject({
      public_id: 'civic-link/reports/report-123/original',
      upload_preset: 'ml_default',
      overwrite: true,
      resource_type: 'image',
      exif: false,
      image_metadata: false,
    });
    expect(captured.options.folder).toBeUndefined();
  });

  it('defaults the upload preset to ml_default when unset', async () => {
    delete process.env.CLOUDINARY_UPLOAD_PRESET;
    let capturedOptions;
    mockUploadStream(({ options, callback }) => {
      capturedOptions = options;
      callback(null, { secure_url: 'https://res.cloudinary.com/test/thumb.jpg' });
    });

    await uploadImage(Buffer.from('thumb'), 'report-123', 'thumb');

    expect(capturedOptions.public_id).toBe('civic-link/reports/report-123/thumb');
    expect(capturedOptions.upload_preset).toBe('ml_default');
  });

  it('rejects invalid report ids before touching Cloudinary', async () => {
    await expect(uploadImage(Buffer.from('x'), '../escape', 'original')).rejects.toThrow(
      'Invalid reportId for Cloudinary upload'
    );
    expect(cloudinary.uploader.upload_stream).not.toHaveBeenCalled();
  });

  it('rejects when the Cloudinary callback returns an error', async () => {
    mockUploadStream(({ callback }) => {
      callback(new Error('upload denied'), null);
    });

    await expect(uploadImage(Buffer.from('x'), 'report-123')).rejects.toThrow('upload denied');
  });

  it('rejects when the stream emits an error', async () => {
    mockUploadStream(({ handlers }) => {
      handlers.error(new Error('stream failed'));
    });

    await expect(uploadImage(Buffer.from('x'), 'report-123')).rejects.toThrow('stream failed');
  });

  it('rejects when Cloudinary returns no secure URL', async () => {
    mockUploadStream(({ callback }) => {
      callback(null, { public_id: 'civic-link/reports/report-123/original' });
    });

    await expect(uploadImage(Buffer.from('x'), 'report-123')).rejects.toThrow(
      'Cloudinary upload returned no secure URL'
    );
  });
});

describe('deleteImages', () => {
  beforeEach(() => {
    cloudinary.uploader.destroy.mockReset();
  });

  it('destroys both original and thumb assets with cache invalidation', async () => {
    cloudinary.uploader.destroy.mockResolvedValue({ result: 'ok' });

    await deleteImages('report-123');

    expect(cloudinary.uploader.destroy).toHaveBeenCalledTimes(2);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith(
      'civic-link/reports/report-123/original',
      { invalidate: true }
    );
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith(
      'civic-link/reports/report-123/thumb',
      { invalidate: true }
    );
  });

  it('ignores invalid report ids', async () => {
    await deleteImages('../escape');
    expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
  });

  it('never throws when Cloudinary deletion fails', async () => {
    cloudinary.uploader.destroy.mockRejectedValue(new Error('network error'));
    await expect(deleteImages('report-123')).resolves.toBeUndefined();
  });
});
