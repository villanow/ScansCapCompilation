# ScansCapCompilation

Reúne los capítulos nuevos de varios scans. Cada enlace lleva a la web original.
No se copian capítulos. Las portadas se enlazan desde la web del scan.

Si eres de un scan y quieres que quitemos tu web, abre un "Issue" en este repositorio.

Vistas previas del apartado Descubrir: se actualizan desde Actions > "Vistas previas".

Cada obra pertenece a un solo scan y tiene un identificador fijo (`id` en `web/series.json`). La biblioteca del lector se guarda en su navegador.

Condiciones de las fuentes (revisadas el 30 dic 2026):
- Imperio Manhwa prohíbe el uso automatizado: solo va como enlace, sin capítulos ni capturas.
- Ragna prohíbe extraer contenido de forma masiva: ya no se repasa serie por serie. Se siguen leyendo su portada, su directorio (pocas páginas) y la ficha de cada serie nueva una vez. Pendiente pedirles permiso.

Copia de seguridad: en la sección Copia de la barra inferior se exporta e importa un JSON (formato "scanscap-copia", versión 1) con biblioteca, historial, favoritos antiguos y modo +18. No incluye la sesión ni se sube a ningún servidor.

## Cuentas (Discord)

- Inicio de sesión solo con Discord mediante Supabase Auth (PKCE). El código está en `web/cuenta.js`.
- La URL del proyecto y la clave publicable son públicas. La clave Secret y el Client Secret de Discord no van en este repositorio.
- En Supabase: Site URL y Redirect URL = `https://villanow.github.io/ScansCapCompilation/`.
- El perfil (`public.profiles`) lo crea un trigger; la web solo lo lee.
- La biblioteca y el progreso no se sincronizan todavía.
- Borrar una cuenta a petición: Supabase → Authentication → Users → eliminar el usuario, y comprobar en Table Editor → profiles que su fila ya no está. No borra su cuenta de Discord.
