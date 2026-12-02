# core/error

`messageOf(error)` turns a caught `unknown` into its message: an `Error`'s `message`, otherwise `String(error)`.

```ts
import { messageOf } from "core/error";

try {
	await work();
} catch (error) {
	log.error(messageOf(error));
}
```
