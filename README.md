# Arjé · Escritor de libros

Aplicación web en español que desarrolla un libro a partir del título y una tabla de contenidos de diez capítulos. Incluye subtítulo y descripción del libro, descripciones breves de los capítulos, prólogo y fuentes consultadas. El modelo determina la extensión de cada capítulo según su contenido, sin una cuota de palabras. Sigue el Manual de estilo de Moris Polanco v1.5 integrado, con la opción de aplicar o desactivar sus pautas editoriales KDP.

El modelo predeterminado es **`openai/gpt-5.4-mini`**, mediante OpenRouter. También puede seleccionar NVIDIA Nemotron 3.5 Super VL gratuito, GLM 5.3 Flash u otro identificador de modelo que genere texto.

## Desplegar en GitHub y Vercel

1. Descomprima el ZIP y suba su contenido a un repositorio de GitHub. `package.json`, `vercel.json` y las carpetas `api`, `server` y `public` deben quedar en la raíz del proyecto; subir solo el ZIP no despliega la aplicación.
2. En Vercel, seleccione **Add New → Project** e importe el repositorio.
3. Utilice esta configuración, incluida en `vercel.json`:

   | Ajuste | Valor |
   |---|---|
   | Framework Preset | Other |
   | Root Directory | Carpeta que contiene `package.json`, normalmente `./` |
   | Build Command | `npm run build` |
   | Output Directory | `public` |
   | Install Command | `npm ci` |
   | Node.js | 22.x |
   | Fluid Compute | Activado |

4. Pulse **Deploy**. Abra el sitio y seleccione **Conectar OpenRouter** para introducir y comprobar su clave. No necesita variables de entorno ni una clave dentro del repositorio.

La generación se divide en solicitudes independientes. Vercel permite hasta 300 segundos a la función de generación; la aplicación cancela cada solicitud a OpenRouter después de dos minutos. El navegador también aplica un límite de 130 segundos. El libro completo puede tardar más, porque cada sección tiene su propia petición.

## Ejecutar en un equipo

Requiere Node.js 22 y un navegador moderno. No utiliza dependencias externas de ejecución ni de compilación.

```sh
npm ci
npm run dev
```

Abra `http://localhost:3000`. Use `npm start` para ejecutar sin recarga automática. La interfaz necesita el servidor; no abra `public/index.html` como archivo independiente.

## Preparar el libro

1. Introduzca el título y los diez títulos de capítulo, uno por línea. Puede añadir subtítulo, autor y una descripción del libro que explique tema, enfoque, tesis o premisa.
2. En **Descripción breve de cada capítulo**, puede escribir qué desarrollará cada uno. Si deja una descripción vacía, se completará a partir de la memoria de continuidad cuando termine ese capítulo, sin una petición adicional. Las descripciones se muestran debajo del título en el lector y en Word, Markdown y texto; también se conservan en el proyecto JSON. Puede editarlas mientras la escritura esté en pausa.
3. Elija género, lector, variedad del español y tratamiento. Entre los géneros está **Reportaje periodístico**, con instrucciones para atribuir fuentes y distinguir hechos, testimonios e interpretaciones, sin inventar entrevistas ni declaraciones.
4. Consulte o edite el manual integrado, o importe uno en formato `.md` o `.txt`. El manual base está en `public/manual-estilo.md`.
5. Active o desactive **Aplicar lineamientos editoriales KDP para no ficción**. La casilla viene activada. Puede cambiarla en pausa; afectará a las operaciones posteriores.
6. Añada extractos y referencias en el campo de fuentes. Conecte OpenRouter y pulse **Escribir mi libro**.

Al iniciar la generación se fijan el título, el índice y los ajustes principales para mantener la coherencia. Las fuentes, las descripciones de capítulo y la casilla KDP pueden cambiarse en pausa. Cambiar las fuentes deja pendiente la preparación de la bibliografía. **Nuevo libro** abre otro proyecto; guarde antes una copia del actual.

## Extensión, secciones y continuidad

- Cada capítulo tiene **extensión libre según su contenido**. El modelo desarrolla lo que necesita la tesis, los hechos, los ejemplos y sus límites. Los capítulos pueden tener longitudes diferentes.
- El plan distribuye cada capítulo en **cuatro secciones temáticas**, con un máximo de **cinco secciones internas**. Cada sección puede tener una extensión diferente; no recibe un presupuesto de palabras.
- Se escribe una sección, se guarda, se revisa y se vuelve a guardar antes de solicitar la siguiente. La revisión editorial puede desactivarse antes de iniciar el proyecto.
- Cada respuesta de redacción debe contener una sola sección con su subtítulo `###`. Una respuesta con varias secciones se rechaza y conserva el texto aceptado anteriormente.
- No se añaden secciones ni se alarga o recorta un capítulo para alcanzar una cifra. Después de redactar y revisar sus secciones se guarda la continuidad y se pasa al siguiente.
- El contador es informativo: no bloquea capítulos breves o extensos ni activa ciclos de ajuste. La revisión puede desarrollar ideas incompletas o condensar repeticiones por razones de contenido.
- **Pasar al siguiente capítulo** cancela la operación actual, conserva el borrador y continúa. El capítulo queda pendiente y puede recuperarse con **Retomar este capítulo**. No se cuenta como terminado.
- Cada capítulo completo conserva una memoria para orientar los siguientes y evitar repeticiones. Los capítulos omitidos se identifican como pendientes, sin dar por demostradas sus conclusiones.

El contador usa secuencias de letras Unicode o cifras; los guiones y apóstrofos internos unen componentes. Los subtítulos internos cuentan; el título y la descripción breve de cada capítulo quedan fuera, al igual que los datos de portada y la bibliografía. `teórico-práctico` cuenta como una palabra; `50 %`, como una; `12 000`, como dos. Otros programas pueden contar de forma distinta.

## Prólogo y fuentes consultadas

Después de trabajar los capítulos se redacta un **prólogo de unas 800 palabras**, aceptando **750–850**. En las exportaciones aparece antes del capítulo 1. Tiene un máximo de tres intentos de ajuste y puede editarse en pausa.

La bibliografía se presenta como **Fuentes consultadas**, en el sistema Chicago de notas y bibliografía: orden alfabético, títulos de libros en cursiva y sangría francesa en Word. Se utilizan únicamente las referencias aportadas en el campo de fuentes. La aplicación no navega, no abre enlaces y no verifica que una fuente exista o se haya consultado. Los datos incompletos se señalan para completarlos; no se deben inventar citas, páginas, DOI ni fechas de consulta.

Si no se aportan fuentes, no se solicita al modelo una bibliografía ficticia: se conserva un aviso y la exportación queda identificada como borrador. Puede añadir referencias y continuar, o editar el apartado directamente con los datos comprobados.

El manuscrito **no tiene una extensión total predefinida**. La barra de avance refleja capítulos y apartados terminados; el contador muestra las palabras realmente escritas. Se conserva la extensión solicitada para el prólogo, de unas 800 palabras. La bibliografía y las descripciones no se suman al contador del manuscrito.

## Manual y opción KDP

La sección 6 del manual incorpora las seis pautas editoriales solicitadas: entrada directa en el problema y alcance en el capítulo 1; párrafos de 60–110 palabras, evitando más de 140; subtítulos informativos; una tesis por capítulo sin redefiniciones repetidas; distinción conceptual, ejemplo y objeción; tablas estrechas y cierre que conduce al siguiente capítulo.

Con KDP activado, se aplica al ensayo, divulgación, libro práctico, texto académico y reportaje. Para respetar la extensión por contenido y el máximo de cinco secciones, la indicación del manual de separar subtítulos cada 500–650 palabras se sustituye en las peticiones por una división temática, sin intervalos fijos. El manual original del proyecto se conserva. La novela conserva su tratamiento narrativo. Con KDP desactivado se retira esa sección del manual enviado al modelo y dejan de imponerse sus pautas específicas de párrafos; el resto del manual, la extensión según el contenido y el máximo de cinco secciones siguen vigentes.

El manual acompaña todas las operaciones editoriales, incluido el plan y la memoria. Los manuales personalizados se conservan; la sección KDP se añade al mensaje únicamente cuando corresponde. Los proyectos que usaban el manual base v1.4 se actualizan a v1.5 al abrirse, conservando el manuscrito.

El lector muestra avisos de expresiones excluidas y datos pendientes. Con KDP activado añade observaciones sobre la legibilidad de los párrafos, sin advertencias por extensión de capítulos o distancia entre subtítulos. Los avisos son orientativos: la calidad conceptual y la fidelidad a las fuentes requieren revisión editorial.

## Guardar, pausar y exportar

- **Pausar** cancela la operación actual. **Reanudar** retoma desde la última sección aceptada; una respuesta cortada no se añade como completa.
- El avance se guarda en `localStorage`, en ese navegador y dominio. No hay sincronización entre equipos ni generación después de cerrar la pestaña.
- **Guardar proyecto** descarga un JSON con configuración, manual, plan, capítulos, descripciones, prólogo, bibliografía y avance. **Abrir proyecto** permite retomarlo en otro equipo. La clave queda excluida.
- La aplicación avisa si no puede guardar en el navegador. Web Locks evita generaciones simultáneas en pestañas del mismo origen cuando el navegador lo admite.
- Puede leer y editar capítulos en pausa. Tras editar, reanude para actualizar la memoria; se conserva la extensión de la edición. Revise los capítulos posteriores si cambian sus antecedentes.
- Descargue el manuscrito en **Word (.docx), Markdown (.md) o texto (.txt)**. Word es un archivo OpenXML auténtico, con portada, índice, prólogo, descripciones, encabezados, saltos de página y bibliografía. Los subtítulos internos usan Heading 3.
- Las exportaciones incompletas o con fuentes pendientes se identifican como borradores, también en el nombre del archivo.

## OpenRouter y modelos

`openai/gpt-5.4-mini` utiliza `reasoning.effort: none` y no envía temperatura. Nemotron Super VL usa su configuración propia para desactivar razonamiento. GLM 5.3 Flash mantiene el razonamiento activado, solicita esfuerzo bajo y reserva un mínimo de 8192 tokens para razonamiento y respuesta.

Si un proveedor rechaza expresamente un parámetro opcional con HTTP 400 antes de generar texto, se permite un solo reintento con los campos básicos, los mismos mensajes y el mismo modelo. No se reintentan automáticamente errores de saldo, contexto ni respuestas que ya empezaron a generarse. Los modelos de embeddings no sirven para redactar libros.

La conexión consulta el catálogo de modelos y comprueba la clave. La clave se conserva en memoria de la pestaña; no se escribe en proyectos, almacenamiento del navegador ni registros del servidor. Viaja desde el navegador al servidor del despliegue y desde allí al endpoint fijo de OpenRouter. Cada usuario aporta su propia clave.

El modelo predeterminado es de pago; los cargos corresponden a la cuenta de OpenRouter. La aplicación muestra los tokens y el coste comunicados por el proveedor, que pueden ser parciales si una operación se interrumpe. Un libro con revisión necesita al menos **92 solicitudes sin referencias** o **93 con bibliografía**: un plan, 40 secciones, 40 revisiones, diez memorias, un prólogo y, si corresponde, una bibliografía. Los ajustes del prólogo y los reintentos solicitados por el usuario pueden añadir solicitudes; los capítulos no generan peticiones para cuadrar palabras. El manual también consume tokens de entrada.

Los modelos gratuitos están sujetos a cuotas y disponibilidad. La comprobación de conexión muestra la cuota gratuita restante cuando OpenRouter la comunica. Al agotarse, el avance se conserva para reanudar después.

## Actualizar una instalación

Sustituya los archivos del repositorio por los del ZIP, espere el nuevo despliegue de Vercel y recargue la aplicación. Introduzca de nuevo la clave. Las versiones anteriores que conservaban Qwen, GLM o Nemotron como valor predeterminado pasan una sola vez a GPT-5.4 mini; las elecciones guardadas con esta versión se respetan.

Los proyectos antiguos sin prólogo, bibliografía o descripciones se abren con esos campos pendientes. Los capítulos antiguos conservan íntegros su texto, su memoria y su estado de finalización, cualquiera que sea su extensión. Un capítulo que estaba detenido en un ajuste pasa a guardar su continuidad sin recortarse ni ampliarse. Si había una quinta sección ya recibida pendiente de revisión, se recupera antes de continuar. Las cuotas antiguas de palabras del plan quedan sustituidas por la política actual, sin reescribir capítulos ya aceptados.

## Comprobar el proyecto

```sh
npm run check
```

Comprueba la sintaxis y ejecuta pruebas de API, validación, SSE y NDJSON fragmentado, cancelación, tiempos de espera, compatibilidad de parámetros y errores sin secretos. También cubre libros completos con respuestas simuladas y capítulos de extensiones diferentes, ausencia de ajustes por palabras, pausa, salto y recuperación de capítulos, KDP opcional, descripciones, importación de versiones anteriores, prólogo, bibliografía y exportación Word.

Se amplían los márgenes técnicos de transmisión, edición e importación para conservar capítulos largos y sus copias. Las solicitudes a la API mantienen un presupuesto de tokens y un tiempo de espera finitos; estos límites técnicos no son cuotas editoriales de palabras.

Las pruebas no usan claves reales ni realizan solicitudes de pago. Validan el funcionamiento con servicios simulados; la calidad del texto y la disponibilidad real dependen del modelo y de los materiales.

Documentación: [GPT-5.4 mini en OpenRouter](https://openrouter.ai/openai/gpt-5.4-mini), [streaming](https://openrouter.ai/docs/api/reference/streaming), [límites](https://openrouter.ai/docs/api/reference/limits), [duración de funciones Vercel](https://vercel.com/docs/functions/configuring-functions/duration).
