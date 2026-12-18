/**
 * Secure AWS SDK v3 & API Gateway client for PureAir Life.
 *
 * Credentials are NEVER sent to or read from the browser. This module runs
 * strictly on the server (Node server or Vercel serverless function) and reads
 * configuration from process.env:
 *   - AWS_API_GATEWAY_URL (optional HTTP API endpoint from aws/template.yaml)
 *   - AWS_REGION (defaults to ap-south-1)
 *   - DYNAMODB_HISTORY_TABLE
 *   - DYNAMODB_PREFS_TABLE
 *   - SNS_TOPIC_ARN
 *   - S3_REPORTS_BUCKET
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand
} from '@aws-sdk/lib-dynamodb';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const DEFAULT_REGION = 'ap-south-1';

/** @type {DynamoDBDocumentClient | null} */
let docClient = null;
/** @type {SNSClient | null} */
let snsClient = null;
/** @type {S3Client | null} */
let s3Client = null;

function getRegion() {
  return (process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || DEFAULT_REGION).trim();
}

function hasServerAwsCredentials() {
  return Boolean(
    (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) ||
    process.env.AWS_ROLE_ARN ||
    process.env.AWS_EXECUTION_ENV
  );
}

/**
 * Inspect which AWS integrations are configured via environment variables.
 * Exposes booleans only — never returns keys, bucket names, or ARNs.
 */
export function getAwsIntegrationStatus() {
  const apiGatewayUrl = (process.env.AWS_API_GATEWAY_URL || '').trim();
  const hasCreds = hasServerAwsCredentials();
  const historyTable = (process.env.DYNAMODB_HISTORY_TABLE || '').trim();
  const prefsTable = (process.env.DYNAMODB_PREFS_TABLE || '').trim();
  const snsTopic = (process.env.SNS_TOPIC_ARN || '').trim();
  const s3Bucket = (process.env.S3_REPORTS_BUCKET || '').trim();

  const apiGateway = /^https:\/\/[a-z0-9.-]+/i.test(apiGatewayUrl);
  const dynamodb = Boolean(apiGateway || (hasCreds && (historyTable || prefsTable)));
  const sns = Boolean(apiGateway || (hasCreds && snsTopic));
  const s3 = Boolean(apiGateway || (hasCreds && s3Bucket));
  const lambda = apiGateway;
  const awsConfigured = Boolean(apiGateway || dynamodb || sns || s3);

  let mode = 'local-only';
  if (apiGateway) mode = 'api-gateway-lambda';
  else if (awsConfigured) mode = 'direct-sdk';

  return {
    awsConfigured,
    mode,
    services: { lambda, apiGateway, dynamodb, sns, s3 }
  };
}

function getDocClient() {
  if (!docClient) {
    const raw = new DynamoDBClient({ region: getRegion(), maxAttempts: 3 });
    docClient = DynamoDBDocumentClient.from(raw, {
      marshallOptions: { removeUndefinedValues: true }
    });
  }
  return docClient;
}

function getSnsClient() {
  if (!snsClient) {
    snsClient = new SNSClient({ region: getRegion(), maxAttempts: 3 });
  }
  return snsClient;
}

function getS3Client() {
  if (!s3Client) {
    s3Client = new S3Client({ region: getRegion(), maxAttempts: 3 });
  }
  return s3Client;
}

/**
 * Forward a request to the configured Amazon API Gateway HTTP API.
 * @param {string} path
 * @param {'GET' | 'POST'} method
 * @param {Record<string, any>} [body]
 */
async function callApiGateway(path, method, body) {
  const base = (process.env.AWS_API_GATEWAY_URL || '').trim().replace(/\/+$/, '');
  if (!base) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const headers = { 'Content-Type': 'application/json' };
    const apiToken = (process.env.AWS_API_GATEWAY_TOKEN || '').trim();
    if (apiToken) headers['x-pureair-token'] = apiToken;

    const response = await fetch(`${base}${path}`, {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(body || {}) : undefined,
      signal: controller.signal
    });
    const data = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 502, data: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Record an observed AQI snapshot into DynamoDB when configured.
 * Fails silently with `stored: false` so live telemetry never breaks.
 *
 * @param {Record<string, any>} snapshot
 * @returns {Promise<{ stored: boolean, mode: string }>}
 */
export async function recordAqiSnapshot(snapshot) {
  const table = (process.env.DYNAMODB_HISTORY_TABLE || '').trim();
  if (!table || !hasServerAwsCredentials()) {
    return { stored: false, mode: 'local-only' };
  }

  try {
    const ttlSeconds = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
    await getDocClient().send(
      new PutCommand({
        TableName: table,
        Item: {
          cityId: String(snapshot.cityId),
          observedAt: String(snapshot.observedAt || snapshot.fetchedAt),
          aqi: snapshot.aqi,
          pm25: snapshot.pm25,
          pm10: snapshot.pm10,
          temp: snapshot.temp,
          humidity: snapshot.humidity,
          visibilityMeters: snapshot.visibilityMeters,
          provider: snapshot.provider,
          expiresAt: ttlSeconds
        }
      })
    );
    return { stored: true, mode: 'direct-sdk' };
  } catch {
    return { stored: false, mode: 'aws-error' };
  }
}

/**
 * Fetch recent historical snapshots for a city from DynamoDB.
 *
 * @param {string} cityId
 * @returns {Promise<{ ok: boolean, items: any[], mode: string }>}
 */
export async function getCityAqiHistory(cityId) {
  const gw = await callApiGateway(`/winter/history?cityId=${encodeURIComponent(cityId)}`, 'GET');
  if (gw?.ok && Array.isArray(gw.data?.items)) {
    return { ok: true, items: gw.data.items, mode: 'api-gateway-lambda' };
  }

  const table = (process.env.DYNAMODB_HISTORY_TABLE || '').trim();
  if (!table || !hasServerAwsCredentials()) {
    return { ok: false, items: [], mode: 'local-only' };
  }

  try {
    const out = await getDocClient().send(
      new QueryCommand({
        TableName: table,
        KeyConditionExpression: 'cityId = :cid',
        ExpressionAttributeValues: { ':cid': String(cityId) },
        ScanIndexForward: false,
        Limit: 24
      })
    );
    return { ok: true, items: out.Items || [], mode: 'direct-sdk' };
  } catch {
    return { ok: false, items: [], mode: 'aws-error' };
  }
}

/**
 * Save alert preferences to API Gateway / DynamoDB when configured.
 *
 * @param {string} subscriberId
 * @param {Record<string, any>} preferences
 */
export async function savePreferencesToAws(subscriberId, preferences) {
  const gw = await callApiGateway('/winter/preferences', 'POST', { subscriberId, preferences });
  if (gw) {
    return {
      ok: gw.ok,
      mode: 'api-gateway-lambda',
      message: gw.ok
        ? 'Alert preferences saved to AWS DynamoDB via Lambda.'
        : 'AWS API Gateway returned an error; kept in browser storage.'
    };
  }

  const table = (process.env.DYNAMODB_PREFS_TABLE || '').trim();
  if (!table || !hasServerAwsCredentials()) {
    return {
      ok: true,
      mode: 'local-only',
      message: 'AWS not configured on server; preferences saved locally in browser.'
    };
  }

  try {
    await getDocClient().send(
      new PutCommand({
        TableName: table,
        Item: {
          subscriberId: String(subscriberId),
          preferences,
          updatedAt: new Date().toISOString()
        }
      })
    );
    return {
      ok: true,
      mode: 'direct-sdk',
      message: 'Alert preferences synced to Amazon DynamoDB.'
    };
  } catch {
    return {
      ok: false,
      mode: 'aws-error',
      message: 'Could not reach Amazon DynamoDB; kept in browser storage.'
    };
  }
}

/**
 * Load alert preferences from API Gateway / DynamoDB when configured.
 *
 * @param {string} subscriberId
 */
export async function loadPreferencesFromAws(subscriberId) {
  const gw = await callApiGateway(
    `/winter/preferences?subscriberId=${encodeURIComponent(subscriberId)}`,
    'GET'
  );
  if (gw?.ok) {
    return { ok: true, preferences: gw.data?.preferences || null, mode: 'api-gateway-lambda' };
  }

  const table = (process.env.DYNAMODB_PREFS_TABLE || '').trim();
  if (!table || !hasServerAwsCredentials()) {
    return { ok: false, preferences: null, mode: 'local-only' };
  }

  try {
    const out = await getDocClient().send(
      new GetCommand({
        TableName: table,
        Key: { subscriberId: String(subscriberId) }
      })
    );
    return { ok: true, preferences: out.Item?.preferences || null, mode: 'direct-sdk' };
  } catch {
    return { ok: false, preferences: null, mode: 'aws-error' };
  }
}

/**
 * Publish an opt-in winter safety notification through Amazon SNS or API Gateway.
 *
 * @param {Record<string, any>} payload
 */
export async function publishAlertToAws(payload) {
  const gw = await callApiGateway('/winter/alerts', 'POST', payload);
  if (gw) {
    return {
      ok: gw.ok,
      dispatched: Boolean(gw.data?.dispatched),
      mode: 'api-gateway-lambda',
      message: gw.data?.message || 'Alert processed by AWS Lambda + SNS.'
    };
  }

  const topicArn = (process.env.SNS_TOPIC_ARN || '').trim();
  if (!topicArn || !hasServerAwsCredentials()) {
    return {
      ok: true,
      dispatched: false,
      mode: 'local-only',
      message: 'Amazon SNS is not configured; alert handled in browser only.'
    };
  }

  try {
    await getSnsClient().send(
      new PublishCommand({
        TopicArn: topicArn,
        Subject: `PureAir Winter Alert: ${String(payload.cityName || 'City')}`.slice(0, 100),
        Message: String(payload.message || 'Air quality or fog threshold exceeded.')
      })
    );
    return {
      ok: true,
      dispatched: true,
      mode: 'direct-sdk',
      message: 'Safety notification published to Amazon SNS.'
    };
  } catch {
    return {
      ok: false,
      dispatched: false,
      mode: 'aws-error',
      message: 'Amazon SNS publish failed; check IAM permissions and topic ARN.'
    };
  }
}

/**
 * Archive a Winter Safety report JSON snapshot in Amazon S3.
 *
 * @param {Record<string, any>} reportPayload
 */
export async function archiveReportToAws(reportPayload) {
  const gw = await callApiGateway('/winter/reports', 'POST', reportPayload);
  if (gw) {
    return {
      ok: gw.ok,
      storedInS3: Boolean(gw.data?.storedInS3),
      key: gw.data?.key,
      mode: 'api-gateway-lambda',
      message: gw.data?.message || 'Report processed by AWS Lambda + S3.'
    };
  }

  const bucket = (process.env.S3_REPORTS_BUCKET || '').trim();
  if (!bucket || !hasServerAwsCredentials()) {
    return {
      ok: true,
      storedInS3: false,
      mode: 'local-only',
      message: 'Amazon S3 is not configured; report ready for local JSON download.'
    };
  }

  const citySlug =
    String(reportPayload.cityId || 'city')
      .replace(/[^a-z0-9_-]/gi, '')
      .slice(0, 40) || 'city';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const key = `reports/${citySlug}/${stamp}.json`;

  try {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: JSON.stringify(reportPayload, null, 2),
        ContentType: 'application/json; charset=utf-8',
        ServerSideEncryption: 'AES256'
      })
    );
    return {
      ok: true,
      storedInS3: true,
      key,
      mode: 'direct-sdk',
      message: 'Winter safety report archived to Amazon S3.'
    };
  } catch {
    return {
      ok: false,
      storedInS3: false,
      mode: 'aws-error',
      message: 'Amazon S3 upload failed; download report locally instead.'
    };
  }
}
