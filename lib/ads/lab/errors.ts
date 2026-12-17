// ADS-17-LAB · error con mensaje pensado para la persona (en castellano). Las funciones puras del laboratorio lo lanzan al
// validar; las acciones lo devuelven tal cual y todo lo demás pasa por `publicError`.
export class AdsLabError extends Error {
  readonly userMessage: string;
  constructor(userMessage: string) {
    super(userMessage);
    this.name = 'AdsLabError';
    this.userMessage = userMessage;
  }
}
