"""Login-token checks shared by every API router.

Use `from core.auth import JWTAuth` instead of ninja_jwt's own JWTAuth: this
one also rejects tokens from devices the user logged out of ("Log out of
other devices" in Settings -> Password, which stamps
User.sessions_revoked_at). TokenController does the same for /token/refresh,
so a logged-out device can't just fetch a new access token either.
"""
from ninja_extra import ControllerBase, api_controller, http_post
from ninja_extra.permissions import AllowAny
from ninja_jwt.authentication import JWTAuth as BaseJWTAuth
from ninja_jwt.controller import TokenVerificationController, schema
from ninja_jwt.exceptions import AuthenticationFailed
from ninja_jwt.settings import api_settings
from ninja_jwt.tokens import RefreshToken

from accounts.models import User

SESSION_ENDED_MESSAGE = "You were logged out of this device. Please log in again."


def issued_before_revocation(user, token):
    """True if `token` was issued before the user last logged out of their
    other devices. Compared in whole seconds (the precision of "iat"), so the
    fresh tokens handed to the device that did the logging out still pass."""
    revoked_at = user.sessions_revoked_at
    if revoked_at is None:
        return False
    issued_at = token.get("iat")
    return issued_at is None or issued_at < int(revoked_at.timestamp())


class JWTAuth(BaseJWTAuth):
    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if issued_before_revocation(user, validated_token):
            raise AuthenticationFailed(SESSION_ENDED_MESSAGE)
        return user


# Replaces ninja_jwt's NinjaJWTDefaultController (registered in config/urls.py)
# with its /token/verify and /token/refresh endpoints. Not /token/pair: it hands
# out tokens for a password alone, which would skip the login code.
@api_controller("/token", permissions=[AllowAny], tags=["token"], auth=None)
class TokenController(ControllerBase, TokenVerificationController):
    auto_import = False

    @http_post(
        "/refresh",
        response=schema.obtain_pair_refresh_schema.get_response_schema(),
        url_name="token_refresh",
        operation_id="token_refresh",
    )
    def refresh_token(self, refresh_token: schema.obtain_pair_refresh_schema):
        # Builds (and so validates) the new access token first, so an expired
        # or broken refresh token gets ninja_jwt's usual error.
        response = refresh_token.to_response_schema()
        token = RefreshToken(refresh_token.refresh)
        user = User.objects.filter(**{api_settings.USER_ID_FIELD: token[api_settings.USER_ID_CLAIM]}).first()
        if user is None or issued_before_revocation(user, token):
            raise AuthenticationFailed(SESSION_ENDED_MESSAGE)
        return response
