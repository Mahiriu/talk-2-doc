from ninja import Schema
from datetime import date

class PatientRegisterSchema(Schema):
    email: str
    password: str
    first_name: str
    last_name: str
    date_of_birth: date
    phone: str

class DoctorRegisterSchema(Schema):
    email: str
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

class TokenOutSchema(Schema):
    access: str
    refresh: str
    user: UserOutSchema


