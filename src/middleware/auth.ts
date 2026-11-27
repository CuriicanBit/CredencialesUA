import { NextFunction, Request, Response } from 'express';
import { ensureSchemaReady, withDbRetry } from '../db/index.ts';
import { getOrCreateUser } from '../db/users.ts';

export interface PrintRoomRequest extends Request {
  dbUserId?: number;
  operatorLabel?: string;
}

let cachedOperator: { id: number; displayName: string } | null = null;

export const printRoomSession = async (
  req: PrintRoomRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    await ensureSchemaReady();
    if (!cachedOperator) {
      const dbUser = await withDbRetry(() =>
        getOrCreateUser(
          'sala-impresion-ua-talca',
          'credenciales-talca@uautonoma.cl',
          'Sala de Impresión · Sede Talca'
        )
      );
      cachedOperator = {
        id: dbUser.id,
        displayName: dbUser.displayName || 'Sala de Impresión · Sede Talca',
      };
    }
    req.dbUserId = cachedOperator.id;
    req.operatorLabel = cachedOperator.displayName;
    next();
  } catch (error) {
    cachedOperator = null;
    console.error('Error resolving print room operator:', error);
    return res
      .status(500)
      .json({ error: 'No se pudo conectar o inicializar la base de datos.' });
  }
};
