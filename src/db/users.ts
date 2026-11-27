import { db, withDbRetry } from './index.ts';
import { users } from './schema.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null
) {
  try {
    const result = await withDbRetry(() =>
      db
        .insert(users)
        .values({
          uid,
          email,
          displayName: displayName ?? null,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email,
            displayName: displayName ?? null,
          },
        })
        .returning()
    );

    return result[0];
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('No se pudo sincronizar el usuario en la base de datos.', {
      cause: error,
    });
  }
}
