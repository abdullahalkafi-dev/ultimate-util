import type { FastifyInstance } from 'fastify';
import { paletteBodySchema } from '@uu/shared';
import { registerOwnedCrud } from '../../core/crud/owned-crud.js';
import { PaletteModel } from './palette.model.js';

export async function paletteRoutes(app: FastifyInstance) {
  registerOwnedCrud(app, {
    basePath: '/palettes',
    model: PaletteModel,
    bodySchema: paletteBodySchema,
  });
}
