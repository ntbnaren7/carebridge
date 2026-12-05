import { handle } from '../server.mjs';

export default async function handler(req, res) {
  return handle(req, res);
}
