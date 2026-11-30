# Arjé · Escritor de libros

Aplicación web en español para desarrollar un libro a partir de un **título, una descripción y una tabla de contenidos de diez capítulos**. La descripción es opcional y orienta el plan editorial y todos los capítulos. Cada capítulo se comprueba contra un objetivo exacto de **2500 palabras de cuerpo**, para un total de **25 000 palabras**. Incluye el **Manual de estilo de Moris Polanco v1.4 completo**, sin resumir ni modificar el archivo original.

El modelo predeterminado es **NVIDIA Nemotron 3.5 Super VL (gratuito)**, con el identificador de OpenRouter `nvidia/nemotron-3.5-super-vl:free`. También se incluye **GLM 5.3 Flash** (`z-ai/glm-5.3-flash`) como opción, además del campo para otro modelo generativo. La generación utiliza el modelo seleccionado.

Al abrir un proyecto anterior que conserve Qwen o GLM como modelo predeterminado, se actualiza una sola vez a Nemotron 3.5 Super VL gratuito. Se conserva todo el manuscrito. Las elecciones de modelo guardadas a partir de esta versión se respetan.

**Nemotron 3.5 Embed 8B** no se usa para redactar: es un modelo de vectores para búsquedas, no un generador de capítulos. La variante **Super VL** seleccionada sí devuelve texto.

## Desplegar desde GitHub en Vercel

1. Descomprima el ZIP en una carpeta.
2. Cree un repositorio de GitHub y suba **el contenido descomprimido**, incluyendo `api`, `server`, `public`, `package.json`, `package-lock.json` y `vercel.json`. `package.json` debe quedar en la raíz del repositorio. El ZIP por sí solo no despliega la aplicación.
3. En Vercel, abra **Add New → Project**, importe el repositorio y elija estos valores si no se detectan automáticamente:

   | Ajuste | Valor |
   |---|---|
   | Framework Preset | Other |
   | Root Directory | La carpeta que contiene `package.json` (normalmente `./`) |
   | Build Command | `npm run build` |
   | Output Directory | `public` |
   | Install Command | `npm ci` |
   | Node.js | 22.x |
   | Fluid Compute | Activado |

4. Pulse **Deploy**.
5. Abra el sitio, pulse **Conectar OpenRouter**, introduzca su clave y compruebe la conexión. No necesita configurar variables de entorno ni guardar la clave en GitHub o Vercel.

`vercel.json` configura las funciones: 300 segundos por operación de generación y 30 segundos para comprobar la conexión. Cada bloque usa una solicitud independiente; el libro completo puede tardar más que esos límites porque no se genera dentro de una sola función.

## Ejecutar en un equipo

Requiere Node.js 22 y un navegador moderno. No hay dependencias externas de ejecución ni de compilación.

```sh
npm ci
npm run dev
```

Abra `http://localhost:3000`. Para ejecutar sin recarga automática:

```sh
npm start
```

No abra `public/index.html` directamente como un archivo: la aplicación necesita sus funciones de servidor.

## Escribir un libro

1. Introduzca el título y los **diez títulos de capítulo, uno por línea**. Puede pegar un índice numerado; no incluya subtítulos en líneas adicionales.
2. Añada una descripción del tema, la idea central, el enfoque o la premisa narrativa. Se conserva al guardar y abrir el proyecto, y se envía al modelo durante el plan, la redacción y la revisión. También puede indicar autor, género, lector, variedad del español, tratamiento, fuentes y un primer párrafo propio.
3. Consulte el manual integrado. Puede editarlo o importar un archivo `.md` o `.txt` antes de empezar. El archivo original está en `public/manual-estilo.md`.
4. Conecte OpenRouter y elija **NVIDIA Nemotron 3.5 Super VL (gratuito)**. La comprobación usa la clave actual, consulta el catálogo en vivo y muestra la cuota gratuita restante cuando el servicio la comunica. Si el modelo no aparece, la aplicación lo comunica y conserva la elección hasta que el usuario la cambie.
5. Pulse **Escribir mi libro**. Se preparará un plan editorial para los diez capítulos.
6. Cada capítulo se redacta en cuatro bloques de unas 625 palabras; por defecto, cada bloque pasa después por una revisión editorial con el manual completo. Si falta desarrollo, se solicita una ampliación.
7. La aplicación cuenta el texto realmente recibido. Reescribe el final cuando sobra o falta extensión. Solo declara el capítulo completo si tiene exactamente 2500 palabras y se ha guardado su memoria de continuidad.
8. En **Manuscrito** puede seleccionar un capítulo, leerlo o editarlo cuando la generación está detenida. Después de editar, reanude para ajustar la extensión y actualizar la memoria. Los capítulos posteriores ya escritos deben revisarse si la edición cambia sus antecedentes.
9. Descargue el libro en **Word (.docx), Markdown (.md) o texto (.txt)**. Los documentos incompletos se identifican como borradores. La exportación Word usa un archivo OpenXML auténtico con portada, índice de títulos, encabezados y saltos de página; no es un HTML renombrado.

La configuración de título, índice y manual queda fijada al iniciar el manuscrito para mantener su coherencia. **Nuevo libro** abre otro proyecto. Guarde antes una copia del actual.

## Pausar y recuperar

- **Pausar** cancela la operación en curso y conserva los bloques ya aceptados. El proveedor podría cobrar los tokens que alcanzó a generar.
- **Reanudar** continúa desde el último bloque terminado. Una respuesta cortada nunca se incorpora como si estuviera completa.
- El avance se guarda en `localStorage`, en ese navegador y en ese dominio. No se sincroniza entre equipos. La aplicación mantiene un proyecto activo por navegador y dominio.
- **Guardar proyecto** descarga un JSON con el manual, plan, borradores, revisiones, capítulos, memorias y contadores. **Abrir proyecto** permite retomarlo en otro navegador o equipo. La clave de API se excluye.
- Recargar o cerrar la pestaña detiene la generación. No hay un trabajo en segundo plano después de cerrar el navegador. Al volver, introduzca la clave de nuevo y reanude.
- Si el navegador bloquea el almacenamiento o se queda sin espacio, se muestra un aviso para descargar el proyecto.
- Web Locks impide dos generaciones simultáneas desde pestañas del mismo origen en navegadores compatibles.

## Qué significa «2500 palabras»

El contador es determinista y compartido por el cliente y el servidor: cada secuencia de letras Unicode o cifras cuenta como una palabra; los guiones y apóstrofos internos unen sus componentes. Los signos aislados no cuentan. El título de capítulo y los metadatos se excluyen.

Ejemplos: `teórico-práctico` cuenta como una palabra; `50 %`, como una; `12 000`, como dos; `12,50`, como dos. Un procesador de textos puede aplicar convenciones distintas. El total exacto se refiere al contador de esta aplicación.

Los modelos no obedecen siempre una extensión exacta. Hay un máximo de **ocho intentos de ajuste por capítulo y por ejecución** para limitar el consumo. Si no se alcanza la cifra, la aplicación conserva el mejor texto, informa de su extensión real y se detiene. Se puede editar o volver a reanudar. Nunca recorta frases ni añade palabras mecánicamente para fingir un resultado terminado.

## Estilo, continuidad y fuentes

El manual completo se envía en el mensaje de sistema de **todas** las operaciones: plan, borrador, revisión, ajuste y memoria. La sección de decisiones pendientes del manual se conserva y se identifica como pendiente. La extensión orientativa de las frases no se impone como una cuota mecánica.

El capítulo siguiente recibe el plan y las memorias de los anteriores para mantener términos, argumentos, ejemplos, cronología y asuntos abiertos. Es una ayuda a la coherencia, no una garantía de ausencia de contradicciones.

Hay avisos locales para varias expresiones excluidas por el manual y para marcas `[verificar fuente]`. La aplicación no navega ni abre enlaces para comprobar bibliografía. Las fuentes deben aportarse como extractos o datos con su referencia. Se instruye al modelo para que no invente citas, páginas, enlaces, estadísticas o experiencias personales. **La revisión de fondo y de fuentes sigue siendo necesaria antes de publicar.**

## Claves y costes

- La clave se conserva en una variable de la pestaña. No se escribe en `localStorage`, cookies, proyectos exportados ni archivos del servidor.
- Viaja por HTTPS desde el navegador a la función de Vercel y desde ella a la API fija de OpenRouter. El propietario del despliegue controla ese servidor; use su propio despliegue o uno de confianza.
- El código no registra claves, prompts ni manuscritos. Los errores del proveedor se clasifican por contexto, tokens, mensajes y parámetros rechazados; se muestran diagnósticos sin reproducir el error crudo, que podría contener datos privados.
- Cada usuario aporta su clave. No hay una clave compartida del propietario ni variables de entorno obligatorias.
- La variante `:free` seleccionada tiene tarifa de tokens cero, pero está sujeta a disponibilidad y cuotas. Con modelos de pago, los costes se cargan a OpenRouter. La pantalla acumula el coste comunicado por el proveedor y los tokens recibidos. La cifra puede ser parcial si una solicitud se corta o el proveedor omite el coste; no es una factura ni un presupuesto.
- Un libro con revisión activada necesita al menos 91 solicitudes: un plan, 40 bloques de redacción, 40 revisiones y 10 memorias. Los ajustes y ampliaciones añaden solicitudes. El manual completo forma parte de cada entrada y también consume tokens.
- Las cuotas de los modelos gratuitos dependen de la cuenta de OpenRouter y pueden impedir terminar el libro en un solo día. La aplicación muestra el saldo de solicitudes gratuitas comunicado al comprobar la conexión y conserva el progreso al agotarse la cuota. Reanude cuando se restablezca. Véanse los [límites oficiales](https://openrouter.ai/docs/api/reference/limits).
- La modalidad gratuita de NVIDIA tiene sus propias condiciones de uso y tratamiento de las solicitudes, accesibles desde el diálogo de conexión y la [página del modelo](https://openrouter.ai/nvidia/nemotron-3.5-super-vl:free).

## Compatibilidad de modelos y actualización del despliegue

Nemotron 3.5 Super VL admite desactivar el razonamiento. Esta aplicación usa ese ajuste para dedicar la salida a la redacción. Es una configuración específica del modelo, no una regla que se aplique indiscriminadamente a otros modelos.

GLM 5.3 Flash mantiene el razonamiento activado. Cuando se elige GLM, esta versión solicita esfuerzo bajo, excluye ese contenido de la respuesta visible y reserva un mínimo de 8192 tokens de salida para cubrir razonamiento y texto final. El objetivo de palabras del manuscrito no cambia. Para GLM no se envía `reasoning.enabled: false`.

Cuando un proveedor rechaza expresamente un parámetro opcional con HTTP 400, se hace como máximo un reintento con los mismos mensajes y el mismo modelo, usando solo los campos básicos. No se reintentan automáticamente errores de saldo, contexto o respuestas que ya hayan empezado a generar texto.

Para actualizar un sitio ya desplegado, sustituya los archivos del repositorio por los del ZIP y permita que Vercel despliegue el nuevo commit. Después recargue la aplicación e introduzca de nuevo la clave. Los proyectos anteriores siguen siendo compatibles; si no tenían descripción, ese campo se abre vacío.

Referencia técnica: [razonamiento de GLM 5.3 Flash](https://docs.nvidia.com/nim/vision-language-models/latest/get-started/advanced/get-started-glm-5-3-flash.html#control-reasoning-effort).

## Comprobaciones

```sh
npm run check
```

Verifica la sintaxis y ejecuta pruebas con el runner incluido en Node. Las pruebas cubren:

- API HTTP, autenticación, origen, validación y errores sin revelar la clave.
- SSE y NDJSON con paquetes fragmentados, Unicode, errores intermedios y respuestas incompletas.
- Un libro entero de diez capítulos y 25 000 palabras con respuestas simuladas.
- Corrección de extensión, límite de intentos, pausa y reanudación sin duplicar capítulos.
- Recuperación de un fallo al crear la memoria sin regenerar el capítulo.
- Compatibilidad con el razonamiento obligatorio de GLM, reserva de tokens, reintento acotado por parámetros y diagnósticos sin secretos.
- Conservación de la descripción y transmisión de su contenido a todas las operaciones editoriales.
- Importación de proyectos, exclusión de secretos y exportación OpenXML.

No se incluye una clave real ni se realizan llamadas de pago en las pruebas. La calidad de la prosa y la respuesta real del modelo dependen del servicio y de los materiales proporcionados.

## Estructura

```text
api/                  Funciones Node para Vercel
server/               Validación, prompts y conexión con OpenRouter
public/               Interfaz estática y manual original
public/js/domain.mjs  Contador y formato del proyecto
public/js/engine.mjs  Flujo recuperable de generación
public/js/exports.mjs Exportaciones y contenedor DOCX
scripts/              Comprobación de archivos para el despliegue
tests/                Pruebas con servicios simulados
server.mjs            Servidor local equivalente
vercel.json           Configuración de despliegue y cabeceras
```

Documentación de referencia: [OpenRouter: Nemotron Super VL gratuito](https://openrouter.ai/nvidia/nemotron-3.5-super-vl:free), [GLM 5.3 Flash](https://openrouter.ai/z-ai/glm-5.3-flash), [streaming](https://openrouter.ai/docs/api/reference/streaming), [clave actual](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-key), [duración de funciones Vercel](https://vercel.com/docs/functions/configuring-functions/duration).
