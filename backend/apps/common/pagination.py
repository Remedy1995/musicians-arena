from rest_framework.pagination import PageNumberPagination


class OptionalMarketplacePagination(PageNumberPagination):
    """Paginate only when a client opts in, preserving older list responses."""

    page_size = 5
    page_size_query_param = "page_size"
    max_page_size = 20

    def paginate_queryset(self, queryset, request, view=None):
        if "page" not in request.query_params and "page_size" not in request.query_params:
            return None
        return super().paginate_queryset(queryset, request, view)
