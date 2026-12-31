# Webmodel

Chatbot con Gemini en una interfaz de terminal retro.

**Pruébalo aquí: https://webmodel-psi.vercel.app**

[![Captura del chatbot](docs/screenshot.png)](https://webmodel-psi.vercel.app)

## Qué hace

- Responde preguntas con los modelos Flash de Gemini.
- Recuerda los últimos 20 mensajes de la conversación. Al recargar la página o presionar `CLEAR`, empieza de cero.
- Si un modelo falla o está saturado, prueba con el siguiente.
- La API key se queda en el servidor y nunca llega al navegador.

## Cómo funciona

| Archivo | Función |
| --- | --- |
| `index.html` | La interfaz completa, en HTML, CSS y JavaScript sin librerías. |
| `api/chat.mjs` | Función de Vercel que recibe los mensajes en `/api/chat` y consulta a Gemini. |

El backend prueba los modelos en este orden:

1. `gemini-3.5-flash-lite`
2. `gemini-3.8-flash`
3. `gemini-3.6-flash`

Para cambiar el orden o usar otros modelos, edita la lista `MODELS` en `api/chat.mjs`.

## Publica tu propia copia

1. Haz un fork de este repositorio.
2. Crea una API key en [Google AI Studio](https://aistudio.google.com/apikey).
3. Importa el fork en [Vercel](https://vercel.com/new). No necesita comando de build ni dependencias.
4. Agrega la variable de entorno `GEMINI_API_KEY` con tu key y publica.

Si agregas o cambias la key después de publicar, haz un redeploy para que Vercel la use.

El chat no tiene login, así que cualquier persona con el enlace usa la cuota de tu key.

## Errores comunes

| Mensaje | Qué hacer |
| --- | --- |
| `GEMINI_API_KEY IS NOT CONFIGURED ON THE SERVER.` | Agrega la variable en Vercel y haz un redeploy. |
| `GEMINI API KEY REJECTED.` | Revisa que la key esté bien copiada y siga activa. |
| `GEMINI QUOTA EXCEEDED.` | Se acabó la cuota de la key. Espera o revisa tu plan en Google AI Studio. |
| `GEMINI IS OVERLOADED.` | Los servidores de Google están saturados. Intenta de nuevo en un momento. |
