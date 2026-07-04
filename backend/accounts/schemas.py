from ninja import Schema
from datetime import date
from pydantic import EmailStr

class PatientRegisterSchema(Schema):
    email: EmailStr
    password: str
    first_name: str
    last_name: str
    date_of_birth: date
    phone: str

class DoctorRegisterSchema(Schema):
    email: EmailStr
    password: str
    first_name: str
    last_name: str
    date_of_birth: date
    phone: str

class LoginSchema(Schema):
    email: str
    password: str

class UserOutSchema(Schema):
    id: int
    email: str
    role: str
    first_name: str
    last_name: str
    is_verified: bool
    phone: str
    date_of_birth: date | None
    gender: str
    address: str
    profile_picture: str | None

    @staticmethod
    def resolve_profile_picture(obj):
        return obj.profile_picture.url if obj.profile_picture else None

class TokenOutSchema(Schema):
    access: str
    refresh: str
    user: UserOutSchema

class DoctorOutSchema(Schema):
    id: int
    first_name: str
    last_name: str
    credentials: str
    specialization: str
    work_experience_years: int | None
    bio: str
    education: str
    practice_location: str
    profile_picture: str | None

    @staticmethod
    def resolve_first_name(obj):
        return obj.user.first_name

    @staticmethod
    def resolve_last_name(obj):
        return obj.user.last_name

    @staticmethod
    def resolve_profile_picture(obj):
        return obj.user.profile_picture.url if obj.user.profile_picture else None


