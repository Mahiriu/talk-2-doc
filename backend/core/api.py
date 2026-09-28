from ninja import Router
from ninja.pagination import paginate, PageNumberPagination
from ninja_jwt.authentication import JWTAuth
from .models import ActivityLog
from .schemas import ActivityLogOutSchema

router = Router()

"""
API Endpoints

GET /activity-logs  - list the logged-in user's own Audit/History Log entries
                       (paginated; optional action/module/search/date filters)
"""


@router.get("/activity-logs", response=list[ActivityLogOutSchema], auth=JWTAuth())
@paginate(PageNumberPagination, page_size=10)
def list_activity_logs(
    request,
    action: str = None,
    module: str = None,
    search: str = None,
    date_from: str = None,
    date_to: str = None,
):
    # This is a personal activity log — every row's user is the signed-in
    # account itself, never another user's.
    qs = ActivityLog.objects.filter(user=request.user)

    if action:
        qs = qs.filter(action=action)
    if module:
        # `module` is derived from `action`, not a DB column, so translate it
        # to the matching set of actions instead of filtering in Python
        # (which would break the paginator's count).
        matching = [a for a, m in ActivityLog.ACTION_MODULE.items() if m == module]
        qs = qs.filter(action__in=matching)
    if search:
        qs = qs.filter(details__icontains=search)
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)

    return qs

from django.core import serializers
from django.http import HttpResponse

@router.get("/backup", auth=JWTAuth())
def download_backup(request):
    from medical_records.models import Emr
    from payments.models import DoctorPayoutDetail, Payout
    
    objects = []
    if request.user.role == "patient":
        objects.extend(Emr.objects.filter(patient__user=request.user))
    elif request.user.role == "doctor":
        objects.extend(Emr.objects.filter(doctor__user=request.user))
        objects.extend(DoctorPayoutDetail.objects.filter(doctor__user=request.user))
        objects.extend(Payout.objects.filter(doctor__user=request.user))
    elif request.user.role == "staff":
        objects.extend(Emr.objects.all())
        objects.extend(DoctorPayoutDetail.objects.all())
        objects.extend(Payout.objects.all())
        
    data = serializers.serialize("json", objects)
    response = HttpResponse(data, content_type="application/json")
    response['Content-Disposition'] = f'attachment; filename="backup_{request.user.role}.json"'
    return response
