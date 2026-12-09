import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';

export async function createApp(): Promise<INestApplication> {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = configureApp(mod.createNestApplication());
  await app.init();
  return app;
}

export interface Session { token: string; refreshToken: string; tenantId: string; userId: string; api: Api }
export type Api = ReturnType<typeof apiFor>;

export function apiFor(app: INestApplication, token?: string, platform = 'web') {
  const h = (r: request.Test) => {
    r.set('x-client-platform', platform);
    return token ? r.set('authorization', `Bearer ${token}`) : r;
  };
  const srv = app.getHttpServer();
  return {
    get: (p: string) => h(request(srv).get(`/api/v1${p}`)),
    post: (p: string, body?: object) => h(request(srv).post(`/api/v1${p}`)).send(body),
    patch: (p: string, body?: object) => h(request(srv).patch(`/api/v1${p}`)).send(body),
    put: (p: string, body?: object) => h(request(srv).put(`/api/v1${p}`)).send(body),
    delete: (p: string) => h(request(srv).delete(`/api/v1${p}`)),
  };
}

export async function registerTenant(app: INestApplication, platform = 'web'): Promise<Session> {
  const tag = randomUUID().slice(0, 8);
  const res = await apiFor(app).post('/auth/register-tenant', {
    businessName: `Biz ${tag}`, slug: `biz-${tag}`, ownerName: 'Owner Test',
    email: `owner-${tag}@example.test`, password: 'correct-horse-battery',
  });
  if (res.status !== 201) throw new Error(`register failed ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.accessToken, refreshToken: res.body.refreshToken, tenantId: res.body.tenant.id, userId: res.body.user.id, api: apiFor(app, res.body.accessToken, platform) };
}

export async function addUser(app: INestApplication, owner: Session, role: string, platform = 'web'): Promise<Session> {
  const email = `${role.toLowerCase()}-${randomUUID().slice(0, 8)}@example.test`;
  const created = await owner.api.post('/users', { name: `${role} user`, email, password: 'correct-horse-battery', role });
  if (created.status !== 201) throw new Error(`addUser failed ${JSON.stringify(created.body)}`);
  const login = await apiFor(app).post('/auth/login', { email, password: 'correct-horse-battery' });
  return { token: login.body.accessToken, refreshToken: login.body.refreshToken, tenantId: owner.tenantId, userId: created.body.userId, api: apiFor(app, login.body.accessToken, platform) };
}

/** Creates a product sold in PCS (base) and BOX of 50, like the LLD's cabinet handle. */
export async function createHandle(s: Session, sku = `HANDLE-${randomUUID().slice(0, 6)}`) {
  const units = (await s.api.get('/units')).body as { id: string; code: string }[];
  const pcs = units.find((u) => u.code === 'PCS')!.id;
  const box = units.find((u) => u.code === 'BOX')!.id;
  const res = await s.api.post('/products', {
    sku, name: 'Cabinet Handle', taxRate: '18', baseUnitId: pcs, baseSellingPrice: '12',
    additionalUnits: [{ unitId: box, conversionFactor: '50', sellingPrice: '500' }], barcodes: [`QR-${sku}`],
    lowStockThreshold: '20',
  });
  if (res.status !== 201) throw new Error(`product failed ${JSON.stringify(res.body)}`);
  return { product: res.body, pcs, box };
}

/** GST is off by default; tests that verify tax maths switch it on explicitly. */
export async function enableGst(s: Pick<Session, 'api'>) {
  await s.api.put('/settings/gst', { enabled: true }).expect(200);
}
