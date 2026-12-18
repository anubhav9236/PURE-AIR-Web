import { S3Client, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';

const s3 = new S3Client({});
const BUCKET = process.env.S3_REPORTS_BUCKET || '';

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body)
  };
}

export const handler = async (event) => {
  const method = event?.requestContext?.http?.method || 'GET';
  if (!BUCKET) return json(500, { ok: false, error: 'S3_REPORTS_BUCKET is not configured.' });

  try {
    if (method === 'GET') {
      const prefix = String(event?.queryStringParameters?.cityId || '')
        .replace(/[^a-z0-9_-]/gi, '')
        .slice(0, 40);
      const listed = await s3.send(
        new ListObjectsV2Command({
          Bucket: BUCKET,
          Prefix: prefix ? `reports/${prefix}/` : 'reports/',
          MaxKeys: 20
        })
      );
      const items = (listed.Contents || []).map((obj) => ({
        key: obj.Key,
        size: obj.Size,
        lastModified: obj.LastModified
      }));
      return json(200, { ok: true, items });
    }

    if (method === 'POST') {
      const payload = JSON.parse(event?.body || '{}');
      const cityId =
        String(payload?.cityId || 'city')
          .replace(/[^a-z0-9_-]/gi, '')
          .slice(0, 40) || 'city';
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const key = `reports/${cityId}/${stamp}.json`;

      await s3.send(
        new PutObjectCommand({
          Bucket: BUCKET,
          Key: key,
          Body: JSON.stringify(payload, null, 2),
          ContentType: 'application/json; charset=utf-8',
          ServerSideEncryption: 'AES256'
        })
      );

      return json(200, {
        ok: true,
        storedInS3: true,
        key,
        message: 'Winter safety report archived to Amazon S3.'
      });
    }

    return json(405, { ok: false, error: 'Method Not Allowed' });
  } catch (err) {
    console.error('Reports Lambda error:', err?.name || 'Error');
    return json(500, { ok: false, error: 'Failed to process report archive request.' });
  }
};
