from django.apps import AppConfig


class AccountsConfig(AppConfig):
    name = 'accounts'

    def ready(self):
        # Enforce immediate token revocation and forced logout for suspended users
        from ninja_jwt.authentication import JWTBaseAuthentication
        from ninja_jwt.exceptions import AuthenticationFailed
        from ninja_jwt import schema
        from ninja_jwt.settings import api_settings
        from django.contrib.auth import get_user_model

        _original_get_user = JWTBaseAuthentication.get_user

        def _get_user_with_suspension(self, validated_token):
            user = _original_get_user(self, validated_token)
            if getattr(user, "is_suspended", False):
                reason = getattr(user, "suspension_reason", "") or "Account suspended by administrator."
                raise AuthenticationFailed(f"Account suspended: {reason}")
            return user

        JWTBaseAuthentication.get_user = _get_user_with_suspension

        _original_refresh_validate = schema.TokenRefreshOutputSchema.validate_schema

        def _refresh_validate_with_suspension(cls, values):
            res = _original_refresh_validate(values)
            refresh_raw = values.get("refresh") if isinstance(values, dict) else None
            if refresh_raw:
                try:
                    from ninja_jwt.tokens import RefreshToken
                    token_obj = RefreshToken(refresh_raw)
                    user_id = token_obj.payload.get(api_settings.USER_ID_CLAIM)
                    User = get_user_model()
                    user = User.objects.filter(id=user_id).first()
                    if user and getattr(user, "is_suspended", False):
                        reason = getattr(user, "suspension_reason", "") or "Account suspended by administrator."
                        raise AuthenticationFailed(f"Account suspended: {reason}")
                except AuthenticationFailed:
                    raise
                except Exception:
                    pass
            return res

        schema.TokenRefreshOutputSchema.validate_schema = classmethod(_refresh_validate_with_suspension)
