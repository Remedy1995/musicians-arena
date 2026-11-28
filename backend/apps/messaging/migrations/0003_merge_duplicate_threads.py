from django.db import migrations


def merge_duplicate_threads(apps, schema_editor):
    Conversation = apps.get_model("messaging", "Conversation")
    ConversationParticipant = apps.get_model("messaging", "ConversationParticipant")
    Message = apps.get_model("messaging", "Message")

    keepers = {}
    conversations = Conversation.objects.filter(gig__isnull=False).order_by("created_at", "id")
    for conversation in conversations:
        participant_ids = tuple(
            sorted(
                ConversationParticipant.objects.filter(conversation_id=conversation.id)
                .values_list("user_id", flat=True)
            )
        )
        if len(participant_ids) < 2:
            continue
        key = (conversation.gig_id, participant_ids)
        keeper = keepers.get(key)
        if keeper is None:
            keepers[key] = conversation
            continue

        Message.objects.filter(conversation_id=conversation.id).update(conversation_id=keeper.id)
        changed = []
        if keeper.booking_id is None and conversation.booking_id is not None:
            keeper.booking_id = conversation.booking_id
            changed.append("booking")
        if conversation.last_message_at and (
            keeper.last_message_at is None or conversation.last_message_at > keeper.last_message_at
        ):
            keeper.last_message_at = conversation.last_message_at
            changed.append("last_message_at")
        if changed:
            keeper.save(update_fields=changed)
        conversation.delete()


class Migration(migrations.Migration):
    dependencies = [("messaging", "0002_conversation_gig_and_more")]

    operations = [migrations.RunPython(merge_duplicate_threads, migrations.RunPython.noop)]
