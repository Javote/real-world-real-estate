import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";
import type { Guard } from "../contract/guard";
import { errorDeclarado } from "./errores";
import { Cuid, MensajeParaLaWallet, VincularWallet, Wallet, WalletPropia } from "./esquemas";
import { Autorizacion, ClaseDeLaRuta, ReglaDeAcceso } from "./seguridad";

// La wallet de cada uno. El admin no: es el operador, y ya firma toda transacción con la suya. Ninguna es
// de un agente (`nunca`): vincularla es una persona frente a su wallet.
const LA_SUYA: Guard = {
  roles: ["developer", "buyer", "notary", "verifier"],
  acceso: { scopeEnQuery: "Wallet.userId = usuario" }
};

const APAGADO = errorDeclarado("WALLETS_DISABLED", "Linking a wallet is off here");

/** La wallet con que cada persona firma las transacciones de su etapa (SPEC-902 G2-1). */
export class WalletsApi extends HttpApiGroup.make("wallets")
  .add(
    HttpApiEndpoint.get("propia", "/wallets", { success: WalletPropia })
      .annotate(ReglaDeAcceso, LA_SUYA)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("pedirMensaje", "/wallets/challenge", {
      success: MensajeParaLaWallet,
      error: APAGADO
    })
      .annotate(ReglaDeAcceso, LA_SUYA)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.post("vincular", "/wallets", {
      payload: VincularWallet,
      success: Wallet.pipe(HttpApiSchema.status(201)),
      error: [
        APAGADO,
        errorDeclarado("WALLET_LINK_FAILED", "The wallet signature could not be verified"),
        errorDeclarado("WALLET_ALREADY_LINKED", "There is already a linked wallet"),
        errorDeclarado("WALLET_IN_USE", "The wallet belongs to another account")
      ]
    })
      .annotate(ReglaDeAcceso, LA_SUYA)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .add(
    HttpApiEndpoint.delete("revocar", "/wallets/:id", {
      params: { id: Cuid },
      success: HttpApiSchema.NoContent,
      error: errorDeclarado("NOT_FOUND", "Wallet not found")
    })
      .annotate(ReglaDeAcceso, LA_SUYA)
      .annotate(ClaseDeLaRuta, "nunca")
  )
  .middleware(Autorizacion) {}
